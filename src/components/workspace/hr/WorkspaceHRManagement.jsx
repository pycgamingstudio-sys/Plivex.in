import ScheduleReview from "../payroll/ScheduleReview";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { documentExpiryState, filterEmployees, safeDocumentFilename } from "./hrModel";

const PAGE_SIZE = 200;
const MAX_ROWS = 5000;
const panel = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const field = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500";
const label = "block text-sm font-medium text-slate-700";
const buttonClass = "min-h-10";

async function readAll(table, columns, workspaceId) {
  const rows = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

async function readActiveMembers(workspaceId) {
  const rows = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const { data, error } = await supabase.from("workspace_members")
      .select("user_id,name,email")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .order("name")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateLabel(value) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function statusLabel(value) {
  return String(value || "active").replaceAll("_", " ");
}

export default function WorkspaceHRManagement() {
  const { user } = useAuth();
  const workspaceId = user?.workspace_id;
  const [canManage, setCanManage] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const retryKeys = useRef(new Map());

  const load = useCallback(async () => {
    if (!workspaceId) {
      setData(null);
      setCanManage(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data: managePermission, error: permissionError } = await supabase.rpc("main_workspace_hr_can_manage", { w: workspaceId });
      if (permissionError) throw permissionError;
      const manager = managePermission === true;
      setCanManage(manager);
      const specs = [
        ["employees", "workspace_hr_employees", "id,user_id,name,state_code,employee_code,employment_type,employment_status,hire_date,termination_date,job_title,work_email,work_phone,department_id,manager_employee_id,created_at"],
        ["departments", "workspace_hr_departments", "id,name,code,active,created_at"],
        ["contracts", "workspace_hr_employment_contracts", "id,employee_id,starts_on,ends_on,created_at"],
        ["attendance", "workspace_hr_attendance", "id,employee_id,checked_in,checked_out,shift_assignment_id,created_at"],
        ["leave", "workspace_hr_leave_requests", "id,employee_id,leave_type_id,starts_on,ends_on,status,created_at"],
        ["leaveTypes", "workspace_hr_leave_types", "id,name,created_at"],
        ["holidays", "workspace_hr_holidays", "id,name,day,created_at"],
        ["shifts", "workspace_hr_shifts", "id,name,starts_at,ends_at,timezone,break_minutes,days_of_week,active,created_at"],
        ["shiftAssignments", "workspace_hr_shift_assignments", "id,employee_id,shift_id,starts_on,ends_on,created_at"],
        ["documents", "workspace_hr_employee_documents", "id,employee_id,document_type,title,storage_path,issued_on,expires_on,created_at"],
      ];
      const results = await Promise.all(specs.map(([, table, columns]) => readAll(table, columns, workspaceId)));
      let members = [];
      if (manager) {
        try { members = await readActiveMembers(workspaceId); } catch { members = []; }
      }
      const mapped = Object.fromEntries(specs.map(([key], index) => [key, results[index].rows]));
      const departmentsById = new Map(mapped.departments.map((item) => [item.id, item.name]));
      mapped.employees = mapped.employees.map((employee) => ({
        ...employee,
        department_name: departmentsById.get(employee.department_id) || "",
      }));
      mapped.members = members;
      mapped.canManage = manager;
      mapped.truncated = results.some((result) => result.truncated);
      setData(mapped);
    } catch (issue) {
      setCanManage(false);
      setError(issue?.message || "HR records could not be loaded. Check access and retry.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const employees = useMemo(
    () => filterEmployees(data?.employees || [], search, status),
    [data?.employees, search, status],
  );
  const myEmployee = data?.employees?.find((employee) => employee.user_id === user?.id);
  const employeeName = (id) => data?.employees?.find((employee) => employee.id === id)?.name || "Employee";
  const leaveTypeName = (id) => data?.leaveTypes?.find((type) => type.id === id)?.name || "Leave";
  const shiftName = (id) => data?.shifts?.find((shift) => shift.id === id)?.name || "Shift";
  const attendanceShiftName = (assignmentId) => {
    const assignment = data?.shiftAssignments?.find((item) => item.id === assignmentId);
    return assignment ? shiftName(assignment.shift_id) : "";
  };

  const command = async (rpc, cmd, values = {}) => {
    const stamp = JSON.stringify([workspaceId, rpc, cmd, values]);
    if (!retryKeys.current.has(stamp)) retryKeys.current.set(stamp, crypto.randomUUID());
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data: result, error: rpcError } = await supabase.rpc(rpc, {
        w: workspaceId,
        cmd,
        k: retryKeys.current.get(stamp),
        v: values,
      });
      if (rpcError) throw rpcError;
      if (!result?.ok) throw new Error(result?.reason || "The HR action could not be completed.");
      retryKeys.current.delete(stamp);
      setNotice("Changes saved.");
      setRefreshKey((value) => value + 1);
      return true;
    } catch (issue) {
      setError(issue?.message || "The HR action could not be completed.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submitForm = async (event, rpc, cmd, transform = (values) => values) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const values = Object.fromEntries(fields);
    if (cmd === "shift") {
      const days = fields.getAll("days_of_week");
      if (!days.length) {
        const input = form.querySelector('input[name="days_of_week"]');
        input.setCustomValidity("Choose at least one working day.");
        input.reportValidity();
        return;
      }
      values.days_of_week = days.join(",");
    }
    if (await command(rpc, cmd, transform(values))) form.reset();
  };

  const uploadDocument = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const file = values.file;
    if (!(file instanceof File) || !file.size) {
      setError("Choose a PDF, JPG or PNG file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      setError("Documents must be PDF, JPG or PNG and no larger than 10 MB.");
      return;
    }
    const employeeId = values.employee_id;
    const path = `${workspaceId}/${employeeId}/${crypto.randomUUID()}-${safeDocumentFilename(file.name)}`;
    setBusy(true);
    setError("");
    setNotice("");
    const { error: uploadError } = await supabase.storage.from("workspace-hr-documents").upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) {
      setError(uploadError.message || "Document upload failed.");
      setBusy(false);
      return;
    }
    const saved = await command("main_workspace_hr_lifecycle_command", "document", {
      employee_id: employeeId,
      document_type: values.document_type,
      title: values.title,
      storage_path: path,
      issued_on: values.issued_on || "",
      expires_on: values.expires_on || "",
    });
    if (!saved) await supabase.storage.from("workspace-hr-documents").remove([path]);
    setBusy(false);
    if (saved) form.reset();
  };

  const openDocument = async (path) => {
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      setError("Allow pop-ups to open this private document.");
      return;
    }
    tab.opener = null;
    const { data: signed, error: signedError } = await supabase.storage
      .from("workspace-hr-documents")
      .createSignedUrl(path, 60);
    if (signedError || !signed?.signedUrl) {
      tab.close();
      setError(signedError?.message || "This document is not available.");
      return;
    }
    tab.location.href = signed.signedUrl;
  };

  const requestLeave = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    let saved = false;
    if (canManage && values.employee_id) {
      saved = await command("main_workspace_hr_lifecycle_command", "leave_request", {
        employee_id: values.employee_id,
        leave_type_id: values.leave_type_id,
        starts_on: values.starts_on,
        ends_on: values.ends_on,
      });
    } else if (myEmployee) {
      saved = await command("main_workspace_hr_command", "leave", {
        type: values.leave_type_id,
        from: values.starts_on,
        to: values.ends_on,
      });
    } else {
      setError("Link your employee profile to your Plivex account before submitting a personal leave request.");
    }
    if (saved) form.reset();
  };

  if (loading) return <div className="mx-auto max-w-6xl p-4" role="status">Loading HR workspace…</div>;
  if (!data) return (
    <main className="mx-auto max-w-3xl space-y-3 p-4">
      <h1 className="text-2xl font-bold text-slate-950">Human Resources</h1>
      <p className="text-sm text-red-700" role="alert">{error || "Workspace context is not available."}</p>
      <Button variant="outline" onClick={() => setRefreshKey((value) => value + 1)}>Retry loading HR</Button>
    </main>
  );

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">People & Work</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">Human Resources</h1>
          <p className="mt-1 text-sm text-slate-600">Employee records, attendance, leave, shifts and secure documents.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user?.role === "admin" && <Link to="/workspace/payroll" className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Open Payroll</Link>}
          <Button className={buttonClass} variant="outline" onClick={() => setRefreshKey((value) => value + 1)}>Refresh records</Button>
        </div>
      </header>
      {workspaceId && user?.role === "accountant" && ["US","GB","CA","AU","SG"].includes(user.country_code) &&
        <ScheduleReview key={workspaceId} workspace={workspaceId} currency={user.currency_code} />}

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</div>}
      {data?.truncated && <p className="text-sm text-amber-800" role="status">The directory reached its 5,000-record safety limit. Refine your search or contact an administrator for an export.</p>}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="HR overview">
        <div className={panel}><p className="text-sm text-slate-500">Employees in view</p><p className="mt-1 text-2xl font-semibold">{data?.employees.length || 0}</p></div>
        <div className={panel}><p className="text-sm text-slate-500">Active employees</p><p className="mt-1 text-2xl font-semibold">{data?.employees.filter((item) => item.employment_status === "active").length || 0}</p></div>
        <div className={panel}><p className="text-sm text-slate-500">Pending leave</p><p className="mt-1 text-2xl font-semibold">{data?.leave.filter((item) => item.status === "requested").length || 0}</p></div>
        <div className={panel}><p className="text-sm text-slate-500">Documents expiring soon</p><p className="mt-1 text-2xl font-semibold">{data?.documents.filter((item) => ["expired", "expiring"].includes(documentExpiryState(item.expires_on))).length || 0}</p></div>
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Employee directory</h2><p className="text-sm text-slate-500">Employees can exist independently of Plivex login accounts.</p></div>
          <span className="text-sm text-slate-500">{employees.length} shown</span>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_12rem]">
          <label className={label}>Search employees
            <input className={field} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, code, role, email or department" />
          </label>
          <label className={label}>Employment status
            <select className={field} value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              {["active", "probation", "on_leave", "notice_period", "terminated"].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead><tr className="border-b text-xs uppercase tracking-wide text-slate-500">
              <th className="px-2 py-3">Employee</th><th className="px-2 py-3">Department</th><th className="px-2 py-3">Employment</th><th className="px-2 py-3">Joined</th><th className="px-2 py-3">Login</th>
            </tr></thead>
            <tbody>
              {employees.map((employee) => <tr key={employee.id} className="border-b last:border-0">
                <td className="px-2 py-3"><p className="font-medium text-slate-900">{employee.name}</p><p className="text-xs text-slate-500">{employee.employee_code || "No employee code"}{employee.job_title ? ` · ${employee.job_title}` : ""}</p></td>
                <td className="px-2 py-3">{employee.department_name || "Unassigned"}</td>
                <td className="px-2 py-3 capitalize">{statusLabel(employee.employment_status)}<p className="text-xs text-slate-500">{employee.employment_type}</p></td>
                <td className="px-2 py-3">{dateLabel(employee.hire_date)}</td>
                <td className="px-2 py-3">{employee.user_id ? "Linked" : "No login linked"}</td>
              </tr>)}
              {!employees.length && <tr><td colSpan="5" className="px-2 py-8 text-center text-slate-500">No employees match this search.</td></tr>}
            </tbody>
          </table>
        </div>
        {canManage && <details className="mt-4 rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer font-medium">Add employee</summary>
          <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => submitForm(event, "main_workspace_hr_lifecycle_command", "employee_profile")}>
            <label className={label}>Employee name<input name="name" className={field} required minLength="2" maxLength="120" /></label>
            <label className={label}>Employee code<input name="employee_code" className={field} maxLength="40" /></label>
            <label className={label}>Job title<input name="job_title" className={field} maxLength="120" /></label>
            <label className={label}>Department<select name="department_id" className={field}><option value="">Unassigned</option>{data.departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className={label}>Manager<select name="manager_employee_id" className={field}><option value="">No manager</option>{data.employees.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className={label}>Link Plivex login (optional)<select name="user_id" className={field}><option value="">No login account</option>{data.members.map((member) => <option key={member.user_id} value={member.user_id}>{member.name || member.email || member.user_id}</option>)}</select></label>
            <label className={label}>Work email<input name="work_email" type="email" className={field} maxLength="254" /></label>
            <label className={label}>Work phone<input name="work_phone" type="tel" className={field} maxLength="40" /></label>
            <label className={label}>Hire date<input name="hire_date" type="date" className={field} /></label>
            <label className={label}>State / region code<input name="state_code" className={field} defaultValue="*" maxLength="12" /></label>
            <label className={label}>Employment type<select name="employment_type" className={field}><option value="employee">Employee</option><option value="contractor">Contractor</option><option value="intern">Intern</option><option value="temporary">Temporary</option></select></label>
            <label className={label}>Initial status<select name="employment_status" className={field}><option value="active">Active</option><option value="probation">Probation</option></select></label>
            <div className="sm:col-span-2"><Button disabled={busy} className={buttonClass}>Create employee profile</Button></div>
          </form>
        </details>}
        {canManage && data.employees.length > 0 && <div className="mt-3 space-y-2">
          <h3 className="text-sm font-semibold text-slate-700">Employment lifecycle</h3>
          {data.employees.filter((item) => item.employment_status !== "terminated").map((employee) => <details key={employee.id} className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-medium">{employee.name} · {statusLabel(employee.employment_status)}</summary>
            <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => submitForm(event, "main_workspace_hr_lifecycle_command", "employee_update", (values) => ({ ...values, employee_id: employee.id }))}>
              <label className={label}>Status<select name="employment_status" className={field} defaultValue={employee.employment_status}><option value="active">Active</option><option value="probation">Probation</option><option value="on_leave">On leave</option><option value="notice_period">Notice period</option></select></label>
              <label className={label}>Department<select name="department_id" className={field} defaultValue={employee.department_id || ""}><option value="">Unassigned</option>{data.departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label className={label}>Job title<input name="job_title" className={field} defaultValue={employee.job_title || ""} /></label>
              <label className={label}>Manager<select name="manager_employee_id" className={field} defaultValue={employee.manager_employee_id || ""}><option value="">No manager</option>{data.employees.filter((item) => item.id !== employee.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label className={label}>Plivex login<select name="user_id" className={field} defaultValue={employee.user_id || ""}><option value="">No login linked</option>{data.members.map((member) => <option key={member.user_id} value={member.user_id}>{member.name || member.email || member.user_id}</option>)}</select></label>
              <div className="sm:col-span-2"><Button disabled={busy} className={buttonClass}>Save employment changes</Button></div>
            </form>
            <details className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <summary className="cursor-pointer text-sm font-medium text-amber-900">Terminate employment</summary>
              <p className="mt-2 text-sm text-amber-800">This marks the employee as terminated and preserves their historical HR records.</p>
              <Button variant="outline" className={`${buttonClass} mt-2`} disabled={busy} onClick={() => void command("main_workspace_hr_lifecycle_command", "employee_terminate", { employee_id: employee.id })}>Confirm termination</Button>
            </details>
          </details>)}
        </div>}
      </section>

      <section className={panel}>
        <h2 className="text-lg font-semibold">Employment contracts</h2>
        <p className="mt-1 text-sm text-slate-500">Choose contract dates that do not overlap an existing contract for this employee.</p>
        {canManage && <form className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitForm(event, "main_workspace_hr_command", "contract", (values) => ({ employee: values.employee, from: values.from, ...(values.to ? { to: values.to } : {}) }))}>
          <label className={label}>Employee<select name="employee" className={field} required><option value="">Select employee</option>{data.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
          <label className={label}>Starts on<input name="from" type="date" className={field} required /></label>
          <label className={label}>Ends on (optional)<input name="to" type="date" className={field} /></label>
          <div className="sm:col-span-3"><Button className={buttonClass} disabled={busy}>Add employment contract</Button></div>
        </form>}
        <div className="mt-3 space-y-2">{data.contracts.map((contract) => <p key={contract.id} className="border-b pb-2 text-sm last:border-0">{employeeName(contract.employee_id)} · {dateLabel(contract.starts_on)} – {dateLabel(contract.ends_on)}</p>)}{!data.contracts.length && <p className="text-sm text-slate-500">No employment contracts recorded.</p>}</div>
      </section>

      {canManage && <section className={panel}>
        <h2 className="text-lg font-semibold">Departments</h2>
        <div className="mt-2 flex flex-wrap gap-2">{data.departments.map((department) => <span key={department.id} className="rounded-full bg-slate-100 px-3 py-1 text-sm">{department.name}{department.code ? ` · ${department.code}` : ""}</span>)}{!data.departments.length && <p className="text-sm text-slate-500">No departments configured.</p>}</div>
        <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_12rem_auto]" onSubmit={(event) => submitForm(event, "main_workspace_hr_lifecycle_command", "department")}>
          <label className={label}>Department name<input name="name" className={field} required minLength="2" maxLength="100" /></label>
          <label className={label}>Short code<input name="code" className={field} maxLength="20" /></label>
          <div className="self-end"><Button disabled={busy} className={buttonClass}>Add department</Button></div>
        </form>
      </section>}

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Attendance</h2>
          {myEmployee && <div className="flex gap-2"><Button className={buttonClass} disabled={busy} onClick={() => void command("main_workspace_hr_command", "check_in")}>Check in</Button><Button variant="outline" className={buttonClass} disabled={busy} onClick={() => void command("main_workspace_hr_command", "check_out")}>Check out</Button></div>}
        </div>
        {!myEmployee && !canManage && <p className="mt-2 text-sm text-slate-500">Your HR profile is not linked yet. Ask an HR administrator to link your employee record to your Plivex account.</p>}
        {canManage && <details className="mt-3 rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium">Record attendance for an employee</summary>
          <form className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={(event) => submitForm(event, "main_workspace_hr_lifecycle_command", "attendance_record", (values) => ({
            employee_id: values.employee_id,
            checked_in: new Date(values.checked_in).toISOString(),
            checked_out: values.checked_out ? new Date(values.checked_out).toISOString() : "",
          }))}>
            <label className={label}>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{data.employees.filter((employee) => employee.employment_status !== "terminated").map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
            <label className={label}>Check-in time<input name="checked_in" type="datetime-local" className={field} required /></label>
            <label className={label}>Check-out time (optional)<input name="checked_out" type="datetime-local" className={field} /></label>
            <div className="sm:col-span-3"><Button className={buttonClass} disabled={busy}>Save attendance record</Button></div>
          </form>
        </details>}
        <div className="mt-3 space-y-2">
          {data.attendance.slice(0, 30).map((item) => <div key={item.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 text-sm last:border-0">
            <span className="font-medium">{employeeName(item.employee_id)}</span>
            <span className="text-slate-600">{new Date(item.checked_in).toLocaleString()} – {item.checked_out ? new Date(item.checked_out).toLocaleString() : "Currently checked in"}{item.shift_assignment_id ? ` · ${attendanceShiftName(item.shift_assignment_id)}` : ""}</span>
          </div>)}
          {!data.attendance.length && <p className="text-sm text-slate-500">No attendance records yet.</p>}
        </div>
      </section>

      <section className={panel}>
        <h2 className="text-lg font-semibold">Leave and holidays</h2>
        <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={requestLeave}>
          <label className={label}>Leave type<select name="leave_type_id" className={field} required><option value="">Choose leave type</option>{data.leaveTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
          {canManage && <label className={label}>Employee<select name="employee_id" className={field} required={!myEmployee}><option value="">Submit as my own request</option>{data.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>}
          <label className={label}>First day<input name="starts_on" type="date" className={field} required /></label>
          <label className={label}>Last day<input name="ends_on" type="date" className={field} required /></label>
          <div className="sm:col-span-2"><Button className={buttonClass} disabled={busy || !data.leaveTypes.length}>Submit leave request</Button></div>
        </form>
        {canManage && <div className="mt-3 flex flex-wrap gap-2">
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => submitForm(event, "main_workspace_hr_command", "leave_type")}>
            <label className={label}>New leave type<input name="name" className={field} required maxLength="80" placeholder="Annual leave" /></label>
            <Button variant="outline" disabled={busy} className={buttonClass}>Add leave type</Button>
          </form>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => submitForm(event, "main_workspace_hr_command", "holiday")}>
            <label className={label}>Holiday name<input name="name" className={field} required maxLength="120" /></label>
            <label className={label}>Date<input name="day" type="date" className={field} required /></label>
            <Button variant="outline" disabled={busy} className={buttonClass}>Add holiday</Button>
          </form>
        </div>}
        <div className="mt-4 space-y-2">
          {data.leave.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-b pb-2 text-sm last:border-0">
            <div><p className="font-medium">{employeeName(item.employee_id)} · {leaveTypeName(item.leave_type_id)}</p><p className="text-slate-500">{dateLabel(item.starts_on)} – {dateLabel(item.ends_on)} · {statusLabel(item.status)}</p></div>
            {canManage && item.status === "requested" && <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void command("main_workspace_hr_command", "decide_leave", { id: item.id, status: "approved" })}>Approve</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void command("main_workspace_hr_command", "decide_leave", { id: item.id, status: "rejected" })}>Reject</Button></div>}
          </div>)}
          {!data.leave.length && <p className="text-sm text-slate-500">No leave requests yet.</p>}
        </div>
        <div className="mt-4 border-t pt-3"><h3 className="font-medium">Holiday calendar</h3>{data.holidays.map((holiday) => <p key={holiday.id} className="mt-1 text-sm text-slate-600">{dateLabel(holiday.day)} · {holiday.name}</p>)}{!data.holidays.length && <p className="mt-1 text-sm text-slate-500">No holidays configured.</p>}</div>
      </section>

      {canManage && <section className={panel}>
        <h2 className="text-lg font-semibold">Shifts and schedules</h2>
        <form className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => submitForm(event, "main_workspace_hr_lifecycle_command", "shift")}>
          <label className={label}>Shift name<input name="name" className={field} required maxLength="100" placeholder="Day shift" /></label>
          <label className={label}>Start time<input name="starts_at" type="time" className={field} required /></label>
          <label className={label}>End time<input name="ends_at" type="time" className={field} required /></label>
          <label className={label}>Timezone<input name="timezone" className={field} required defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"} placeholder="Asia/Kolkata" /></label>
          <label className={label}>Break (minutes)<input name="break_minutes" type="number" min="0" max="720" className={field} defaultValue="0" /></label>
          <fieldset className="min-w-0 sm:col-span-2" onChange={(e) => e.currentTarget.querySelector("input").setCustomValidity("")}>
            <legend className={label}>Working days</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {weekdays.map((day, index) => (
                <label key={day} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm has-[:checked]:border-blue-300 has-[:checked]:bg-blue-50">
                  <input className="h-4 w-4 accent-[#1749D8]" type="checkbox" name="days_of_week" value={index} defaultChecked={index > 0 && index < 6} />
                  {day}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="lg:col-span-3"><Button className={buttonClass} disabled={busy}>Create shift</Button></div>
        </form>
        <div className="mt-4 space-y-2">{data.shifts.map((shift) => <div key={shift.id} className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-medium">{shift.name} · {shift.starts_at.slice(0, 5)}–{shift.ends_at.slice(0, 5)}</p><p className="text-slate-500">{shift.timezone} · {shift.break_minutes} min break · {shift.days_of_week.map((day) => weekdays[day]).join(", ")}</p></div>)}</div>
        <form className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => submitForm(event, "main_workspace_hr_lifecycle_command", "shift_assign")}>
          <label className={label}>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{data.employees.filter((employee) => employee.employment_status !== "terminated").map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
          <label className={label}>Shift<select name="shift_id" className={field} required><option value="">Select shift</option>{data.shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name}</option>)}</select></label>
          <label className={label}>Starts on<input name="starts_on" type="date" className={field} required /></label>
          <label className={label}>Ends on (optional)<input name="ends_on" type="date" className={field} /></label>
          <div className="lg:col-span-4"><Button variant="outline" className={buttonClass} disabled={busy || !data.shifts.length}>Assign shift</Button></div>
        </form>
        <div className="mt-3 space-y-1 text-sm">{data.shiftAssignments.map((assignment) => <p key={assignment.id} className="text-slate-600">{employeeName(assignment.employee_id)} · {shiftName(assignment.shift_id)} · {dateLabel(assignment.starts_on)} – {dateLabel(assignment.ends_on)}</p>)}</div>
      </section>}

      <section className={panel}>
        <h2 className="text-lg font-semibold">Employee documents</h2>
        <p className="mt-1 text-sm text-slate-500">Private workspace storage; employees can access only their own documents. PDF, JPG and PNG up to 10 MB.</p>
        {canManage && <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={uploadDocument}>
          <label className={label}>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{data.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
          <label className={label}>Document type<select name="document_type" className={field}><option value="contract">Contract</option><option value="identity">Identity</option><option value="tax">Tax</option><option value="qualification">Qualification</option><option value="policy_acknowledgement">Policy acknowledgement</option><option value="other">Other</option></select></label>
          <label className={label}>Document title<input name="title" className={field} required minLength="2" maxLength="140" /></label>
          <label className={label}>File<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className={field} required /></label>
          <label className={label}>Issued on<input name="issued_on" type="date" className={field} /></label>
          <label className={label}>Expires on<input name="expires_on" type="date" className={field} /></label>
          <div className="sm:col-span-2"><Button className={buttonClass} disabled={busy}>Upload private document</Button></div>
        </form>}
        <div className="mt-4 space-y-2">
          {data.documents.map((document) => {
            const expiry = documentExpiryState(document.expires_on);
            return <div key={document.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm last:border-0">
              <div><p className="font-medium">{document.title} · {employeeName(document.employee_id)}</p><p className="text-slate-500">{document.document_type.replaceAll("_", " ")} · expires {dateLabel(document.expires_on)}</p></div>
              <div className="flex items-center gap-2"><span className={expiry === "expired" ? "text-red-700" : expiry === "expiring" ? "text-amber-700" : "text-slate-500"}>{expiry === "no-expiry" ? "No expiry" : statusLabel(expiry)}</span><Button size="sm" variant="outline" onClick={() => void openDocument(document.storage_path)}>Open</Button></div>
            </div>;
          })}
          {!data.documents.length && <p className="text-sm text-slate-500">No employee documents registered.</p>}
        </div>
      </section>
    </main>
  );
}
