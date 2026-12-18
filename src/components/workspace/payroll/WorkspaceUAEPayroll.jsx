import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";
import { Button } from "@/components/ui/button";

const panel = "space-y-3 rounded-xl border bg-white p-4";
const field = "block w-full rounded-lg border p-2";
const label = "block space-y-1 text-sm font-medium";

function monthStart() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

export default function WorkspaceUAEPayroll({ workspaceId }) {
  const [data, setData] = useState(null);
  const [reload, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState(null);
  const [pensionPreview, setPensionPreview] = useState(null);
  const keys = useRef(new Map());

  const load = useCallback(async () => {
    if (!workspaceId) return;
    const [permission, reviewPermission] = await Promise.all([
      supabase.rpc("main_workspace_hr_can_manage", { w: workspaceId }),
      supabase.rpc("main_workspace_hr_can_review", { w: workspaceId }),
    ]);
    if (permission.error || reviewPermission.error) {
      setError(permission.error?.message || reviewPermission.error?.message || "Could not verify HR permissions.");
      setData(null);
      return;
    }
    if (permission.data !== true && reviewPermission.data === true) {
      const [settings, rules, reviewQueue] = await Promise.all([
        supabase.from("workspace_settings").select("country_code,currency_code").eq("workspace_id", workspaceId).maybeSingle(),
        supabase.from("workspace_hr_uae_statutory_rules").select("id,scheme,worker_category,law_code,employment_sector,first_insured_from,first_insured_to,employer_rate,employee_rate,government_rate,salary_basis,contribution_salary_min,contribution_salary_max,effective_from,effective_to,source_title,source_url,source_checked_at,verified_at").eq("workspace_id", workspaceId).order("effective_from", { ascending: false }).limit(500),
        supabase.rpc("main_workspace_hr_uae_review_queue", { w: workspaceId }),
      ]);
      if (settings.error || rules.error || reviewQueue.error || settings.data?.country_code !== "AE" || settings.data?.currency_code !== "AED") {
        setError(settings.error?.message || rules.error?.message || reviewQueue.error?.message || "Could not load the UAE compliance review queue.");
        setData(null);
        return;
      }
      setData({ canManage: false, canReview: true, currency: "AED", rules: rules.data || [], reviewQueue: reviewQueue.data || {} });
      return;
    }
    if (permission.data !== true) {
      const [settings, slips] = await Promise.all([
        supabase.from("workspace_settings").select("country_code,currency_code").eq("workspace_id", workspaceId).maybeSingle(),
        supabase.from("workspace_hr_payslips").select("id,run_id,employee_id,gross,deductions,employer_cost,net,breakdown,published_at,created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(100),
      ]);
      if (settings.error || slips.error || settings.data?.country_code !== "AE" || settings.data?.currency_code !== "AED") {
        setError(settings.error?.message || slips.error?.message || "UAE payroll requires an AED workspace currency.");
        setData(null);
        return;
      }
      setData({ canManage: false, canReview: false, currency: "AED", slips: slips.data || [] });
      return;
    }
    const requests = await Promise.all([
      supabase.from("workspace_settings").select("country_code,currency_code").eq("workspace_id", workspaceId).maybeSingle(),
      supabase.from("workspace_hr_employees").select("id,name,employment_status").eq("workspace_id", workspaceId).eq("country_code", "AE").is("deleted_at", null).order("name").limit(1000),
      supabase.from("workspace_hr_uae_profiles").select("employee_id,employee_code,employment_framework,worker_category,contract_type,hire_date,termination_date,basic_salary,housing_allowance,transport_allowance,other_fixed_allowances,pension_scheme,pension_law_code,pension_first_insured_date,pension_registration_status,pension_employment_sector").eq("workspace_id", workspaceId).order("employee_code").limit(1000),
      supabase.from("workspace_hr_uae_pay_items").select("id,employee_id,item_type,code,amount,effective_from,effective_to").eq("workspace_id", workspaceId).order("effective_from", { ascending: false }).limit(1000),
      supabase.from("workspace_hr_uae_statutory_rules").select("id,scheme,worker_category,law_code,employment_sector,first_insured_from,first_insured_to,employer_rate,employee_rate,government_rate,salary_basis,contribution_salary_min,contribution_salary_max,effective_from,effective_to,source_title,source_url,source_checked_at,verified_at").eq("workspace_id", workspaceId).order("effective_from", { ascending: false }).limit(500),
      supabase.from("workspace_hr_payroll_runs").select("id,period,status,journal_id").eq("workspace_id", workspaceId).eq("country_code", "AE").is("deleted_at", null).order("period", { ascending: false }).limit(100),
      supabase.from("accounting_accounts").select("id,name,account_type").eq("workspace_id", workspaceId).eq("is_active", true).limit(500),
      supabase.from("workspace_hr_uae_wps_providers").select("id,provider_code,provider_name,integration_mode,status,provider_spec_version,provider_spec_verified_at").eq("workspace_id", workspaceId).limit(100),
      supabase.from("workspace_hr_uae_employee_payout_refs").select("employee_id,provider_code,provider_employee_ref,account_last4,verified_at").eq("workspace_id", workspaceId).limit(1000),
      supabase.from("workspace_hr_uae_wps_batches").select("id,payroll_run_id,provider_code,period,status,employee_count,total_net").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(100),
      supabase.from("workspace_hr_payslips").select("id,run_id,employee_id,gross,deductions,employer_cost,net,breakdown,published_at,created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(1000),
    ]);
    const [settings, employees, profiles, payItems, rules, runs, accounts, providers, payoutRefs, batches, slips] = requests;
    const failed = requests.some((result) => result.error);
    if (failed) {
      setError(requests.find((result) => result.error)?.error?.message || "Could not load UAE payroll data.");
      setData(null);
      return;
    }
    if (!settings.data || settings.data.country_code !== "AE" || settings.data.currency_code !== "AED") {
      setError("UAE payroll requires a UAE workspace with AED as its base currency.");
      setData(null);
      return;
    }
    setData({
      currency: settings.data.currency_code || "AED",
      employees: employees.data || [],
      profiles: profiles.data || [],
      payItems: payItems.data || [],
      rules: rules.data || [],
      runs: runs.data || [],
      expenses: (accounts.data || []).filter((account) => account.account_type === "expense"),
      liabilities: (accounts.data || []).filter((account) => account.account_type === "liability"),
      providers: providers.data || [],
      payoutRefs: payoutRefs.data || [],
      batches: batches.data || [],
      slips: slips.data || [],
      canManage: true,
      canReview: reviewPermission.data === true,
    });
  }, [workspaceId]);

  useEffect(() => { void load(); }, [load, reload]);

  const call = async (rpc, values = {}, key = crypto.randomUUID(), command = null) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const args = rpc === "main_workspace_hr_command"
        ? { w: workspaceId, cmd: command, k: key, v: values }
        : { w: workspaceId, k: key, v: values };
      const { data: result, error: issue } = await supabase.rpc(rpc, args);
      if (issue || !result?.ok) throw new Error(issue?.message || result?.message || "The payroll action was not accepted.");
      setNotice(result.status ? `Saved · ${result.status.replaceAll("_", " ")}` : "Saved successfully.");
      refresh((value) => value + 1);
      return result;
    } catch (issue) {
      setError(issue.message || "The payroll action failed.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const submit = (rpc) => async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].filter(([, value]) => value !== ""));
    const stamp = JSON.stringify([rpc, values]);
    if (!keys.current.has(stamp)) keys.current.set(stamp, crypto.randomUUID());
    const result = await call(rpc, values, keys.current.get(stamp));
    if (result) {
      keys.current.delete(stamp);
      form.reset();
    }
  };

  const previewEmployee = async (employeeId, pension = false) => {
    setBusy(true);
    setError("");
    if (pension) setPensionPreview(null); else setPreview(null);
    try {
      const { data: result, error: issue } = await supabase.rpc(
        pension ? "main_workspace_hr_uae_pension_preview" : "main_workspace_hr_uae_payroll_preview",
        { w: workspaceId, e: employeeId, p: monthStart() },
      );
      if (issue) throw issue;
      if (pension) setPensionPreview(result); else setPreview(result);
    } catch (issue) {
      setError(issue.message || "Preview could not be calculated.");
    } finally {
      setBusy(false);
    }
  };

  const runCommand = async (run, command) => {
    const stamp = JSON.stringify([run.id, command]);
    if (!keys.current.has(stamp)) keys.current.set(stamp, crypto.randomUUID());
    const result = await call("main_workspace_hr_command", { run: run.id }, keys.current.get(stamp), command);
    if (result) keys.current.delete(stamp);
  };

  if (!data) return <section className={panel}><h2 className="font-semibold">UAE Payroll</h2><p>{error || "Loading UAE payroll…"}</p><Button variant="outline" onClick={() => refresh((value) => value + 1)}>Retry</Button></section>;

  if (data.canReview && !data.canManage) return <div className="space-y-4">
    <section className={panel}>
      <h2 className="text-lg font-semibold">UAE compliance review queue</h2>
      <p className="text-sm text-slate-600">Independent reviewers can verify statutory evidence and provider references without receiving employee salary profiles, payroll items or full payout references.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    </section>
    <section className={panel}>
      <h3 className="font-semibold">Pension rules</h3>
      {!data.rules.length && <p className="text-sm text-slate-500">No pension rules are awaiting review.</p>}
      {data.rules.map((rule) => <div key={rule.id} className="space-y-1 border-t pt-3 text-sm">
        <p className="font-medium">{rule.scheme.replaceAll("_", " ")} · {rule.law_code} · {rule.verified_at ? "Verified" : "Draft"}</p>
        <p>{rule.worker_category} · {rule.employment_sector} · {rule.effective_from} to {rule.effective_to || "open"} · employee {rule.employee_rate} / employer {rule.employer_rate}</p>
        <p className="break-all">{rule.source_title} · {rule.source_url}</p>
        {!rule.verified_at && <Button size="sm" variant="outline" disabled={busy} onClick={() => void call("main_workspace_hr_uae_statutory_rule_verify", { rule_id: rule.id })}>Verify pension rule</Button>}
      </div>)}
      <form className="grid gap-3 border-t pt-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_pension_rule_create")}>
        <p className="text-sm text-slate-600 sm:col-span-2">Create a sourced draft; a different reviewer must verify it before payroll can use the rule.</p>
        <label className={label}>Scheme<select name="scheme" className={field}><option value="gpssa_federal">GPSSA federal</option><option value="abu_dhabi_pension">Abu Dhabi pension</option><option value="sharjah_pension">Sharjah pension</option><option value="gcc_extension">GCC extension</option></select></label>
        <label className={label}>Law code<select name="law_code" className={field}><option value="federal_law_7_1999">Federal Law 7/1999</option><option value="federal_law_57_2023">Federal Law 57/2023</option><option value="abu_dhabi_law">Abu Dhabi law</option><option value="sharjah_law">Sharjah law</option><option value="gcc_extension">GCC extension</option></select></label>
        <label className={label}>Worker category<select name="worker_category" className={field}><option value="uae_national">UAE national</option><option value="gcc_national">GCC national</option></select></label>
        <label className={label}>Employment sector<select name="employment_sector" className={field}><option value="private">Private</option><option value="government">Government</option></select></label>
        <label className={label}>First insured from<input name="first_insured_from" type="date" className={field} required /></label>
        <label className={label}>First insured through<input name="first_insured_to" type="date" className={field} /></label>
        <label className={label}>Employee rate<input name="employee_rate" type="number" min="0" max="1" step="0.000001" className={field} required /></label>
        <label className={label}>Employer rate<input name="employer_rate" type="number" min="0" max="1" step="0.000001" className={field} required /></label>
        <label className={label}>Government support rate<input name="government_rate" type="number" min="0" max="1" step="0.000001" className={field} defaultValue="0" /></label>
        <label className={label}>Government support salary limit<input name="government_support_salary_limit" type="number" min="0" step="0.01" className={field} /></label>
        <label className={label}>Contribution salary minimum<input name="contribution_salary_min" type="number" min="0" step="0.01" className={field} /></label>
        <label className={label}>Contribution salary maximum<input name="contribution_salary_max" type="number" min="0" step="0.01" className={field} /></label>
        <label className={label}>Salary basis<select name="salary_basis" className={field}><option value="basic_plus_fixed_allowances">Basic + fixed allowances</option><option value="basic_only">Basic only</option></select></label>
        <label className={label}>Effective from<input name="effective_from" type="date" className={field} required /></label>
        <label className={label}>Effective to<input name="effective_to" type="date" className={field} /></label>
        <label className={label}>Source title<input name="source_title" className={field} required /></label>
        <label className={label}>Official HTTPS source URL<input name="source_url" type="url" className={field} required /></label>
        <label className={label}>Source checked at<input name="source_checked_at" type="datetime-local" className={field} required /></label>
        <Button disabled={busy}>Create pension rule draft</Button>
      </form>
    </section>
    <section className={panel}>
      <h3 className="font-semibold">WPS provider specifications</h3>
      {(data.reviewQueue.providers || []).map((provider) => <div key={provider.id} className="space-y-2 border-t pt-3 text-sm">
        <p className="font-medium">{provider.provider_name} · {provider.status} · {provider.integration_mode}</p>
        <p>{provider.provider_spec_version || "Specification not verified"}</p>
        {!provider.provider_spec_verified_at && <form className="grid gap-2 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget)); void call("main_workspace_hr_uae_wps_provider_verify", values, provider.id); }}>
          <label className={label}>Specification version<input name="provider_spec_version" className={field} required /></label>
          <label className={label}>Official HTTPS specification URL<input name="provider_spec_source_url" type="url" className={field} required /></label>
          <label className={label}>Independent review note<input name="review_note" className={field} required /></label>
          <Button size="sm" disabled={busy}>Verify provider specification</Button>
        </form>}
      </div>)}
    </section>
    <section className={panel}>
      <h3 className="font-semibold">Employee payout reference review</h3>
      {(data.reviewQueue.payout_refs || []).map((reference) => <div key={reference.employee_id + reference.provider_code} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
        <p>{reference.employee_name} · {reference.provider_code} · •••• {reference.account_last4 || "----"} · {reference.verified_at ? "Verified" : "Awaiting review"}</p>
        {!reference.verified_at && <Button size="sm" variant="outline" disabled={busy} onClick={() => void call("main_workspace_hr_uae_payout_ref_verify", { employee_id: reference.employee_id, provider_code: reference.provider_code })}>Verify payout reference</Button>}
      </div>)}
    </section>
    <section className={panel}>
      <h3 className="font-semibold">WPS batch status</h3>
      {(data.reviewQueue.batches || []).map((batch, index) => <p key={batch.period + batch.provider_code + index} className="border-t pt-2 text-sm">{batch.period} · {batch.provider_code} · {batch.status.replaceAll("_", " ")} · {batch.employee_count} employees · {data.currency} {batch.total_net}</p>)}
    </section>
  </div>;

  if (!data.canManage) return <section className={panel}>
    <h2 className="text-lg font-semibold">My UAE payslips</h2>
    {!data.slips.length && <p className="text-sm text-slate-500">No published payslips are available.</p>}
    {data.slips.map((slip) => <details key={slip.id} className="border-t pt-2 text-sm">
      <summary>{slip.breakdown?.period || `Payroll run ${slip.run_id.slice(0, 8)}`} · {data.currency} {slip.net}</summary>
      <p>Gross {data.currency} {slip.gross} · deductions {data.currency} {slip.deductions} · employer contribution {data.currency} {slip.employer_cost}</p>
      <p>Published {slip.published_at ? new Date(slip.published_at).toLocaleDateString() : "Not published"}</p>
    </details>)}
  </section>;

  const employeeName = (id) => data.employees.find((employee) => employee.id === id)?.name || data.profiles.find((profile) => profile.employee_id === id)?.employee_code || id;
  const employeeOptions = data.profiles.map((profile) => ({ ...profile, name: data.employees.find((employee) => employee.id === profile.employee_id)?.name || profile.employee_code }));

  return <div className="space-y-4">
    <section className={panel}>
      <div><h2 className="text-lg font-semibold">UAE payroll operations</h2><p className="text-sm text-slate-600">AED · UAE employment framework and pension cohorts are kept separate from India's payroll rules.</p></div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {!data.canManage && <p className="text-sm text-amber-700">HR manager permission is required to view and operate UAE payroll.</p>}
    </section>

    {data.canManage && <>
      <section className={panel}>
        <h3 className="font-semibold">UAE employee payroll profiles</h3>
        <p className="text-sm text-slate-600">Employee identity remains in HR. This profile stores the UAE employment framework, salary and pension classification. Create a matching full-month employment contract in HR before calculating payroll.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_employee_create")}>
          <label className={label}>Employee name<input name="name" className={field} required maxLength="160" /></label>
          <label className={label}>Employee code<input name="employee_code" className={field} required maxLength="40" /></label>
          <label className={label}>Hire date<input name="hire_date" type="date" className={field} required /></label>
          <label className={label}>Termination date<input name="termination_date" type="date" className={field} /></label>
          <label className={label}>Basic monthly salary<input name="basic_salary" type="number" min="0" step="0.01" className={field} required /></label>
          <label className={label}>Housing allowance<input name="housing_allowance" type="number" min="0" step="0.01" className={field} defaultValue="0" /></label>
          <label className={label}>Transport allowance<input name="transport_allowance" type="number" min="0" step="0.01" className={field} defaultValue="0" /></label>
          <label className={label}>Other fixed allowances<input name="other_fixed_allowances" type="number" min="0" step="0.01" className={field} defaultValue="0" /></label>
          <label className={label}>Employment framework<select name="employment_framework" className={field}><option value="mohre_mainland">MOHRE mainland</option><option value="difc">DIFC</option><option value="adgm">ADGM</option><option value="other_free_zone">Other free zone</option></select></label>
          <label className={label}>Worker category<select name="worker_category" className={field}><option value="expatriate">Expatriate</option><option value="uae_national">UAE national</option><option value="gcc_national">GCC national</option></select></label>
          <label className={label}>Contract type<select name="contract_type" className={field}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="temporary">Temporary</option><option value="flexible">Flexible</option></select></label>
          <Button disabled={busy}>Create UAE payroll profile</Button>
        </form>
        <div className="space-y-2 border-t pt-3">
          {!employeeOptions.length && <p className="text-sm text-slate-500">No UAE payroll profiles yet.</p>}
          {employeeOptions.map((profile) => <div key={profile.employee_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div><p className="font-medium">{profile.name} · {profile.employee_code}</p><p className="text-slate-500">{profile.employment_framework.replaceAll("_", " ")} · {profile.worker_category.replaceAll("_", " ")} · {data.currency} {profile.basic_salary}</p></div>
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void previewEmployee(profile.employee_id)}>Base-pay preview</Button>{profile.worker_category !== "expatriate" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void previewEmployee(profile.employee_id, true)}>Pension preview</Button>}</div>
          </div>)}
        </div>
      </section>

      <section className={panel}>
        <h3 className="font-semibold">Variable earnings, overtime and deductions</h3>
        <p className="text-sm text-slate-600">The amount is applied once per eligible monthly payroll period while its effective dates overlap. Overtime is a manually entered amount; no statutory multiplier is inferred.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_pay_item_create")}>
          <label className={label}>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{employeeOptions.map((employee) => <option key={employee.employee_id} value={employee.employee_id}>{employee.name}</option>)}</select></label>
          <label className={label}>Item type<select name="item_type" className={field}><option value="earning">Earning</option><option value="overtime">Manual overtime</option><option value="deduction">Deduction</option><option value="advance_repayment">Advance repayment</option></select></label>
          <label className={label}>Code / reason<input name="code" className={field} required maxLength="80" /></label>
          <label className={label}>Amount ({data.currency})<input name="amount" type="number" min="0" step="0.01" className={field} required /></label>
          <label className={label}>Effective from<input name="effective_from" type="date" className={field} required /></label>
          <label className={label}>Effective to<input name="effective_to" type="date" className={field} /></label>
          <label className={label}>Wage treatment<select name="taxable_or_wage_treatment" className={field}><option value="requires_review">Requires review</option><option value="basic_wage">Basic wage</option><option value="allowance">Allowance</option><option value="excluded">Excluded</option></select></label>
          <Button disabled={busy}>Save payroll item</Button>
        </form>
        <div className="space-y-1 border-t pt-3 text-sm">{data.payItems.map((item) => <p key={item.id}>{employeeName(item.employee_id)} · {item.code} · {item.item_type.replaceAll("_", " ")} · {data.currency} {item.amount} · {item.effective_from}</p>)}</div>
      </section>

      <section className={panel}>
        <h3 className="font-semibold">Pension cohort and verified rule catalogue</h3>
        <p className="text-sm text-slate-600">Pension rates are never guessed. A rule must match scheme, law cohort, worker category, employment sector, first-insured date and effective period, and be independently verified against a recent HTTPS source.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_pension_profile_set")}>
          <label className={label}>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{employeeOptions.filter((employee) => employee.worker_category !== "expatriate").map((employee) => <option key={employee.employee_id} value={employee.employee_id}>{employee.name} · {employee.worker_category}</option>)}</select></label>
          <label className={label}>Pension scheme<select name="pension_scheme" className={field}><option value="gpssa_federal">GPSSA federal</option><option value="abu_dhabi_pension">Abu Dhabi pension</option><option value="sharjah_pension">Sharjah pension</option><option value="gcc_extension">GCC extension</option><option value="not_applicable">Not applicable</option></select></label>
          <label className={label}>Law cohort<select name="pension_law_code" className={field}><option value="federal_law_7_1999">Federal Law 7/1999</option><option value="federal_law_57_2023">Federal Law 57/2023</option><option value="abu_dhabi_law">Abu Dhabi law</option><option value="sharjah_law">Sharjah law</option><option value="gcc_extension">GCC extension</option></select></label>
          <label className={label}>First-ever insured date<input name="pension_first_insured_date" type="date" className={field} /></label>
          <label className={label}>Registration status<select name="pension_registration_status" className={field}><option value="unknown">Unknown</option><option value="pending">Pending</option><option value="registered">Registered</option><option value="suspended">Suspended</option><option value="not_required">Not required</option></select></label>
          <label className={label}>Employment sector<select name="pension_employment_sector" className={field}><option value="private">Private</option><option value="government">Government</option></select></label>
          <Button disabled={busy}>Save pension classification</Button>
        </form>
        {data.canReview && <form className="grid gap-3 border-t pt-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_pension_rule_create")}>
          <label className={label}>Scheme<select name="scheme" className={field}><option value="gpssa_federal">GPSSA federal</option><option value="abu_dhabi_pension">Abu Dhabi pension</option><option value="sharjah_pension">Sharjah pension</option><option value="gcc_extension">GCC extension</option></select></label>
          <label className={label}>Law code<select name="law_code" className={field}><option value="federal_law_7_1999">Federal Law 7/1999</option><option value="federal_law_57_2023">Federal Law 57/2023</option><option value="abu_dhabi_law">Abu Dhabi law</option><option value="sharjah_law">Sharjah law</option><option value="gcc_extension">GCC extension</option></select></label>
          <label className={label}>Worker category<select name="worker_category" className={field}><option value="uae_national">UAE national</option><option value="gcc_national">GCC national</option></select></label>
          <label className={label}>Employment sector<select name="employment_sector" className={field}><option value="private">Private</option><option value="government">Government</option></select></label>
          <label className={label}>First insured from<input name="first_insured_from" type="date" className={field} required /></label>
          <label className={label}>First insured through<input name="first_insured_to" type="date" className={field} /></label>
          <label className={label}>Employee rate<input name="employee_rate" type="number" min="0" max="1" step="0.000001" className={field} required /></label>
          <label className={label}>Employer rate<input name="employer_rate" type="number" min="0" max="1" step="0.000001" className={field} required /></label>
          <label className={label}>Government support rate<input name="government_rate" type="number" min="0" max="1" step="0.000001" className={field} defaultValue="0" /></label>
          <label className={label}>Government support salary limit<input name="government_support_salary_limit" type="number" min="0" step="0.01" className={field} /></label>
          <label className={label}>Contribution salary minimum<input name="contribution_salary_min" type="number" min="0" step="0.01" className={field} /></label>
          <label className={label}>Contribution salary maximum<input name="contribution_salary_max" type="number" min="0" step="0.01" className={field} /></label>
          <label className={label}>Salary basis<select name="salary_basis" className={field}><option value="basic_plus_fixed_allowances">Basic + fixed allowances</option><option value="basic_only">Basic only</option></select></label>
          <label className={label}>Effective from<input name="effective_from" type="date" className={field} required /></label>
          <label className={label}>Effective to<input name="effective_to" type="date" className={field} /></label>
          <label className={label}>Source title<input name="source_title" className={field} required /></label>
          <label className={label}>Official HTTPS source URL<input name="source_url" type="url" className={field} required /></label>
          <label className={label}>Source checked at<input name="source_checked_at" type="datetime-local" className={field} required /></label>
          <Button disabled={busy}>Save pension rule draft</Button>
        </form>}
        <div className="space-y-2 border-t pt-3 text-sm">{data.rules.map((rule) => <div key={rule.id}><p className="font-medium">{rule.scheme.replaceAll("_", " ")} · {rule.law_code} · {rule.verified_at ? "Verified" : "Draft"}</p><p>{rule.worker_category} · {rule.employment_sector} · {rule.effective_from} to {rule.effective_to || "open"} · {rule.employee_rate}/{rule.employer_rate}</p><p className="break-all">{rule.source_title} · {rule.source_url}</p>{!rule.verified_at && data.canReview && <Button size="sm" variant="outline" disabled={busy} onClick={() => void call("main_workspace_hr_uae_statutory_rule_verify", { rule_id: rule.id })}>Verify rule independently</Button>}</div>)}</div>
      </section>

      <section className={panel}>
        <h3 className="font-semibold">Payslips</h3>
        {!data.slips.length && <p className="text-sm text-slate-500">No UAE payslips yet.</p>}
        {data.slips.map((slip) => <details key={slip.id} className="border-t pt-2 text-sm">
          <summary>{employeeName(slip.employee_id)} · {slip.breakdown?.period || "Payroll run"} · {data.currency} {slip.net} · {slip.published_at ? "Published" : "Review"}</summary>
          <p>Gross {data.currency} {slip.gross} · deductions {data.currency} {slip.deductions} · employer contribution {data.currency} {slip.employer_cost}</p>
          <p>Basic {data.currency} {slip.breakdown?.basic_salary} · variable earnings {data.currency} {slip.breakdown?.variable_earnings} · employee pension {data.currency} {slip.breakdown?.employee_pension}</p>
        </details>)}
      </section>

      <section className={panel}>
        <h3 className="font-semibold">Payroll run, approval and accounting</h3>
        <p className="text-sm text-slate-600">A full-month contract is required. Verified pension contributions are included for UAE/GCC nationals; missing or stale rules block calculation. Attendance/leave adjustments and statutory overtime calculations are not applied automatically.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (event) => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          values.period = `${values.period}-01`;
          await call("main_workspace_hr_uae_payroll_run_create", values);
        }}>
          <label className={label}>Payroll month<input name="period" type="month" defaultValue={monthStart().slice(0, 7)} className={field} required /></label>
          <label className={label}>Salary expense account<select name="expense_account" className={field} required><option value="">Select expense account</option>{data.expenses.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label className={label}>Wages payable account<select name="wages_account" className={field} required><option value="">Select liability account</option>{data.liabilities.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label className={label}>Statutory payable account<select name="statutory_account" className={field} required><option value="">Select liability account</option>{data.liabilities.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <Button disabled={busy || !data.profiles.length}>Create draft payroll run</Button>
        </form>
        <div className="space-y-3 border-t pt-3">
          {!data.runs.length && <p className="text-sm text-slate-500">No UAE payroll runs yet.</p>}
          {data.runs.map((run) => <div key={run.id} className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-medium">{run.period} · {run.status.replaceAll("_", " ")} {run.journal_id ? "· Posted to Books" : ""}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {run.status === "draft" && <Button size="sm" disabled={busy} onClick={() => void call("main_workspace_hr_uae_payroll_calculate", { run: run.id })}>Calculate payroll</Button>}
              {run.status === "review" && <Button size="sm" disabled={busy} onClick={() => void runCommand(run, "request")}>Request approval</Button>}
              {run.status === "awaiting_approval" && <Button size="sm" disabled={busy} onClick={() => void runCommand(run, "finalize")}>Finalize approved payroll</Button>}
            </div>
          </div>)}
        </div>
      </section>

      <section className={panel}>
        <h3 className="font-semibold">WPS provider readiness</h3>
        <p className="text-sm text-slate-600">This is provider-neutral preparation only. No SIF file is generated and no wages are transmitted. A real approved provider contract, credentials and adapter certification are still required.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_wps_provider_create")}>
          <label className={label}>Provider code<input name="provider_code" className={field} required maxLength="40" /></label>
          <label className={label}>Provider name<input name="provider_name" className={field} required /></label>
          <label className={label}>Integration mode<select name="integration_mode" className={field}><option value="api">Approved partner API</option><option value="sif_file">Partner SIF file</option></select></label>
          <Button disabled={busy}>Add provider record</Button>
        </form>
        <div className="space-y-3 border-t pt-3 text-sm">{data.providers.map((provider) => <div key={provider.id}><p className="font-medium">{provider.provider_name} · {provider.status} · {provider.integration_mode}</p><p>{provider.provider_spec_version || "No provider specification verified"}</p>{!provider.provider_spec_verified_at && data.canReview && <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget)); void call("main_workspace_hr_uae_wps_provider_verify", values, provider.id); }}><label className={label}>Specification version<input name="provider_spec_version" className={field} required /></label><label className={label}>Official HTTPS specification URL<input name="provider_spec_source_url" type="url" className={field} required /></label><label className={label}>Independent review note<input name="review_note" className={field} required /></label><Button size="sm" disabled={busy}>Verify provider specification</Button></form>}</div>)}</div>
        <form className="grid gap-3 border-t pt-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_payout_ref_set")}>
          <label className={label}>Employee<select name="employee_id" className={field} required><option value="">Select employee</option>{employeeOptions.map((employee) => <option key={employee.employee_id} value={employee.employee_id}>{employee.name}</option>)}</select></label>
          <label className={label}>Provider<select name="provider_code" className={field} required><option value="">Select provider</option>{data.providers.map((provider) => <option key={provider.id} value={provider.provider_code}>{provider.provider_name}</option>)}</select></label>
          <label className={label}>Provider employee reference<input name="provider_employee_ref" className={field} required /></label>
          <label className={label}>Account last four digits<input name="account_last4" inputMode="numeric" pattern="[0-9]{4}" maxLength="4" className={field} /></label>
          <Button disabled={busy}>Save payout reference</Button>
        </form>
        <div className="space-y-1 text-sm">{data.payoutRefs.map((reference) => <p key={reference.employee_id + reference.provider_code}>{employeeName(reference.employee_id)} · {reference.provider_code} · {reference.verified_at ? "Verified" : "Awaiting independent review"} · •••• {reference.account_last4 || "----"} {!reference.verified_at && data.canReview && <Button size="sm" variant="outline" disabled={busy} onClick={() => void call("main_workspace_hr_uae_payout_ref_verify", { employee_id: reference.employee_id, provider_code: reference.provider_code })}>Verify reference</Button>}</p>)}</div>
        <form className="grid gap-3 border-t pt-3 sm:grid-cols-2" onSubmit={submit("main_workspace_hr_uae_wps_batch_prepare")}>
          <label className={label}>Finalized payroll run<select name="payroll_run_id" className={field} required><option value="">Select finalized run</option>{data.runs.filter((run) => run.status === "finalized").map((run) => <option key={run.id} value={run.id}>{run.period}</option>)}</select></label>
          <label className={label}>Provider<select name="provider_code" className={field} required><option value="">Select provider</option>{data.providers.map((provider) => <option key={provider.id} value={provider.provider_code}>{provider.provider_name}</option>)}</select></label>
          <Button disabled={busy}>Prepare WPS readiness batch</Button>
        </form>
        <div className="space-y-1 text-sm">{data.batches.map((batch) => <p key={batch.id}>{batch.period} · {batch.provider_code} · {batch.status.replaceAll("_", " ")} · {batch.employee_count} employees · {data.currency} {batch.total_net}</p>)}</div>
      </section>

      {preview && <section className={panel}><h3 className="font-semibold">UAE base-pay preview · {preview.period}</h3><p>Gross {data.currency} {preview.gross} · deductions {data.currency} {preview.deductions} · net before statutory {data.currency} {preview.net_before_statutory}</p>{employeeOptions.find((employee) => employee.employee_id === preview.employee_id)?.employment_framework === "mohre_mainland" ? <p>Indicative federal-style gratuity estimate {data.currency} {preview.estimated_gratuity}. This is not a final-settlement calculation.</p> : <p className="text-sm text-amber-700">Gratuity is not estimated for this employment framework; a framework-specific rule review is required.</p>}<p className="text-sm text-amber-700">Preview only: attendance adjustments and statutory deductions are not included.</p></section>}
      {pensionPreview && <section className={panel}><h3 className="font-semibold">UAE pension preview</h3><p>Status: {pensionPreview.status}</p>{pensionPreview.status === "preview" ? <><p>Contribution salary {data.currency} {pensionPreview.contribution_salary}</p><p>Employee {data.currency} {pensionPreview.employee_contribution} · Employer {data.currency} {pensionPreview.employer_contribution}</p><p>Law {pensionPreview.law_code} · Source checked {pensionPreview.source_checked_at}</p><p className="text-sm text-amber-700">Preview only; it is not posted to payroll until a payroll run is calculated.</p></> : <p>{pensionPreview.message}</p>}</section>}
    </>}
  </div>;
}
