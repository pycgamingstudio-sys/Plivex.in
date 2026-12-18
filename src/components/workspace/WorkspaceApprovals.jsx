import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";

const panel = "space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const field = "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const ACTIONS = [
  "expense.create", "expense.update", "invoice.issue", "invoice.payment.record", "invoice.refund",
  "purchase_order.approve", "purchase_order.receive", "journal.post", "bank.credit.allocate",
  "bank.debit.allocate", "bank.pay", "payment.refund", "tax.activate", "period.reopen",
  "stock.adjustment", "stock.transfer", "inventory.writeoff", "document.delete", "document.export",
];
const ROLES = ["admin", "manager", "accountant", "employee", "storekeeper"];

function defaultDelegationExpiry() {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function messageOf(error) {
  const code = error?.message || error?.context?.error || "The approval service is unavailable.";
  if (String(code).includes("ACCESS_DENIED")) return "Your workspace role does not have permission for this approval action.";
  return String(code).replaceAll("_", " ").replaceAll("FunctionsHttpError", "Approval service error");
}

export default function WorkspaceApprovals() {
  const { user } = useAuth();
  const workspaceId = user?.workspace_id;
  const [requests, setRequests] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [canConfigure, setCanConfigure] = useState(false);
  const [canDelegate, setCanDelegate] = useState(false);
  const [delegations, setDelegations] = useState([]);
  const [members, setMembers] = useState([]);
  const [delegateMemberId, setDelegateMemberId] = useState("");
  const [delegationPermissions, setDelegationPermissions] = useState(["approval.request", "approval.decide", "approval.read"]);
  const [delegationExpiry, setDelegationExpiry] = useState(defaultDelegationExpiry());
  const [levels, setLevels] = useState(["manager"]);
  const [actionType, setActionType] = useState(ACTIONS[0]);
  const [minimumAmount, setMinimumAmount] = useState("0");
  const [currencyCode, setCurrencyCode] = useState(user?.currency_code || "INR");
  const [expiresAfterHours, setExpiresAfterHours] = useState("168");
  const [escalationAfterHours, setEscalationAfterHours] = useState("24");
  const [loading, setLoading] = useState(true);
  const [escalationRole, setEscalationRole] = useState("admin");
  const [notes, setNotes] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const invoke = useCallback(async (body) => {
    const { data, error: issue } = await supabase.functions.invoke("workspace-approvals", { body });
    if (issue || !data?.ok) throw new Error(data?.error || issue?.message || "APPROVAL_REQUEST_FAILED");
    return data;
  }, []);

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return; }
    setLoading(true);
    setError("");
    const [queue, policyResult, settings, delegationResult, memberResult] = await Promise.all([
      invoke({ action: "request.list" }).catch((issue) => ({ loadError: issue })),
      invoke({ action: "policy.list" }).catch((issue) => ({ loadError: issue })),
      supabase.from("workspace_settings").select("currency_code").eq("workspace_id", workspaceId).maybeSingle(),
      supabase.rpc("main_workspace_permission_delegation_list", { p_workspace_id: workspaceId }),
      supabase.from("workspace_members").select("id,name,email").eq("workspace_id", workspaceId).eq("status", "active").order("name").limit(500),
    ]);
    if (queue.loadError && policyResult.loadError) {
      setRequests([]);
      setPolicies([]);
      setCanConfigure(false);
      setCanDelegate(false);
      setDelegations([]);
      setMembers([]);
      setError(messageOf(queue.loadError));
      setLoading(false);
      return;
    }
    if (queue.loadError) { setRequests([]); setError(messageOf(queue.loadError)); }
    else setRequests(queue.requests || []);
    if (!policyResult.loadError) setPolicies(policyResult.policies || []);
    else setPolicies([]);
    setCanConfigure(!policyResult.loadError);
    const delegationAllowed = !delegationResult.error && delegationResult.data?.ok === true && !memberResult.error;
    setCanDelegate(delegationAllowed);
    setDelegations(delegationAllowed ? delegationResult.data.delegations || [] : []);
    setMembers(delegationAllowed ? memberResult.data || [] : []);
    if (settings.data?.currency_code) setCurrencyCode(settings.data.currency_code);
    setLoading(false);
  }, [workspaceId, invoke]);

  useEffect(() => { void load(); }, [load]);

  const decide = async (request, decision) => {
    setBusy(request.id);
    setError("");
    setNotice("");
    try {
      await invoke({ action: "request.decide", requestId: request.id, decision, note: notes[request.id] || "" });
      setNotice(decision === "approve" ? "Approval decision recorded." : "Request rejected.");
      setNotes((current) => ({ ...current, [request.id]: "" }));
      await load();
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setBusy("");
    }
  };

  const savePolicy = async (event) => {
    event.preventDefault();
    setBusy("policy");
    setError("");
    setNotice("");
    try {
      await invoke({
        action: "policy.save",
        actionType,
        enabled: true,
        minimumAmount: Number(minimumAmount),
        currencyCode: currencyCode.toUpperCase(),
        groups: levels.map((role) => ({ mode: "all", roles: [role] })),
        conditions: {},
        expiresAfterHours: Number(expiresAfterHours),
        escalationAfterHours: Number(escalationAfterHours),
        escalationRole,
      });
      setNotice("Approval policy saved.");
      await load();
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setBusy("");
    }
  };

  const saveDelegation = async (event) => {
    event.preventDefault();
    setBusy("delegation");
    setError("");
    setNotice("");
    try {
      const { data, error: issue } = await supabase.rpc("main_workspace_permission_delegation_create", {
        p_workspace_id: workspaceId,
        p_delegate_member_id: delegateMemberId,
        p_permission_keys: delegationPermissions,
        p_expires_at: new Date(delegationExpiry).toISOString(),
      });
      if (issue || !data?.ok) throw new Error(data?.reason || issue?.message || "DELEGATION_CREATE_FAILED");
      setNotice("Temporary permission delegation created.");
      await load();
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setBusy("");
    }
  };

  const revokeDelegation = async (delegation) => {
    setBusy(delegation.id);
    setError("");
    setNotice("");
    try {
      const { data, error: issue } = await supabase.rpc("main_workspace_permission_delegation_revoke", {
        p_workspace_id: workspaceId,
        p_delegation_id: delegation.id,
      });
      if (issue || !data?.ok) throw new Error(data?.reason || issue?.message || "DELEGATION_REVOKE_FAILED");
      setNotice("Temporary permission delegation revoked.");
      await load();
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setBusy("");
    }
  };

  const toggleDelegationPermission = (permission, checked) => setDelegationPermissions((current) =>
    checked ? [...new Set([...current, permission])] : current.filter((item) => item !== permission));
  const updateLevel = (index, value) => setLevels((current) => current.map((role, i) => i === index ? value : role));
  const pending = requests.filter((request) => request.status === "pending");
  const history = requests.filter((request) => request.status !== "pending");

  return <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
    <header>
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">People & Work · Governance</p>
      <h1 className="mt-1 text-2xl font-bold text-slate-950">Approvals</h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-600">One workspace queue for approval requests, sequential approver levels and policy thresholds. Decisions are validated by the server against your active workspace permissions.</p>
    </header>

    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{notice}</div>}

    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="font-semibold">Pending approvals</h2><p className="text-sm text-slate-500">{pending.length} pending in the latest 200 requests</p></div>
        <Button variant="outline" disabled={Boolean(busy)} onClick={() => void load()}>Refresh queue</Button>
      </div>
      {loading && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Loading approval queue…</p>}
      {!loading && !pending.length && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No pending approval requests are available to your account.</p>}
      {pending.map((request) => <article key={request.id} className="space-y-3 border-t border-slate-200 pt-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h3 className="font-medium">{String(request.action_type).replaceAll(".", " · ").replaceAll("_", " ")}</h3>
            <p className="text-xs text-slate-500">{request.entity_type}{request.entity_id ? ` · ${request.entity_id}` : ""} · {new Date(request.created_at).toLocaleString()}</p></div>
          <p className="font-semibold tabular-nums">{request.currency_code} {Number(request.amount || 0).toLocaleString()}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs text-slate-600">
          <span className="rounded-full bg-amber-50 px-2 py-1">Level {request.current_level || 1} of {request.approval_levels?.length || request.approval_groups?.length || "—"}</span>
          {(request.steps || []).map((step) => <span key={step.id} className="rounded-full bg-slate-100 px-2 py-1">{step.approver_role}: {step.status}{step.escalated_at ? " · escalated" : ""}{step.due_at ? ` · due ${new Date(step.due_at).toLocaleDateString()}` : ""}</span>)}
          {(request.parallel_steps || []).map((step) => <span key={step.id} className="rounded-full bg-slate-100 px-2 py-1">Group {step.group_no} · {step.approver_role}: {step.status}{step.escalated_at ? " · escalated" : ""}{step.due_at ? ` · due ${new Date(step.due_at).toLocaleDateString()}` : ""}</span>)}
          {request.approval_snapshot_hash && <span className="rounded-full bg-teal-50 px-2 py-1">Evidence {String(request.approval_snapshot_hash).slice(0, 12)}…</span>}
        </div>
        <label className="block text-sm">Decision note<textarea className={field + " mt-1 min-h-16"} maxLength={1000} value={notes[request.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} /></label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={Boolean(busy)} onClick={() => void decide(request, "approve")}>Approve</Button>
          <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void decide(request, "reject")}>Reject</Button>
        </div>
      </article>)}
    </section>

    {canConfigure ? <section className={panel}>
      <h2 className="font-semibold">Approval policies</h2>
      <p className="text-sm text-slate-600">Configure a minimum amount and up to five sequential role levels. The server enforces the policy, self-approval restrictions and escalation rules.</p>
      <div className="divide-y">
        {policies.map((policy) => <div key={policy.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <span className="font-medium">{policy.action_type}</span>
          <span className="text-slate-600">{policy.enabled ? "Enabled" : "Disabled"} · {policy.currency_code} {Number(policy.minimum_amount || 0).toLocaleString()} · v{policy.policy_version}</span>
        </div>)}
        {!policies.length && <p className="py-2 text-sm text-slate-500">No policies are visible to your account, or none have been configured.</p>}
      </div>
      <form onSubmit={savePolicy} className="grid gap-3 border-t pt-4 sm:grid-cols-2">
        <label className="text-sm font-medium">Action type<select className={field + " mt-1"} value={actionType} onChange={(event) => setActionType(event.target.value)}>{ACTIONS.map((action) => <option key={action}>{action}</option>)}</select></label>
        <label className="text-sm font-medium">Minimum amount<input className={field + " mt-1"} type="number" min="0" step="0.01" required value={minimumAmount} onChange={(event) => setMinimumAmount(event.target.value)} /></label>
        <label className="text-sm font-medium">Currency code<input className={field + " mt-1"} minLength={3} maxLength={3} pattern="[A-Za-z]{3}" required value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value.toUpperCase())} /></label>
        <label className="text-sm font-medium">Request expiry (hours)<input className={field + " mt-1"} type="number" min="1" max="2160" required value={expiresAfterHours} onChange={(event) => setExpiresAfterHours(event.target.value)} /></label>
        <label className="text-sm font-medium">Escalate after (hours)<input className={field + " mt-1"} type="number" min="1" max="720" required value={escalationAfterHours} onChange={(event) => setEscalationAfterHours(event.target.value)} /></label>
        <label className="text-sm font-medium">Escalation role<select className={field + " mt-1"} value={escalationRole} onChange={(event) => setEscalationRole(event.target.value)}>{["admin", "manager", "accountant"].map((role) => <option key={role}>{role}</option>)}</select></label>
        <div className="space-y-2 sm:col-span-2"><p className="text-sm font-medium">Sequential approver levels</p>
          {levels.map((role, index) => <div key={index} className="flex gap-2"><span className="flex w-20 items-center text-sm text-slate-500">Level {index + 1}</span><select className={field} value={role} onChange={(event) => updateLevel(index, event.target.value)}>{ROLES.map((item) => <option key={item}>{item}</option>)}</select>
            {levels.length > 1 && <Button type="button" size="sm" variant="outline" onClick={() => setLevels((current) => current.filter((_, i) => i !== index))}>Remove</Button>}</div>)}
          {levels.length < 5 && <Button type="button" size="sm" variant="outline" onClick={() => setLevels((current) => [...current, "admin"])}>Add level</Button>}
        </div>
        <div className="sm:col-span-2"><Button type="submit" disabled={Boolean(busy)}>{busy === "policy" ? "Saving…" : "Save approval policy"}</Button></div>
      </form>
    </section> : <p className="text-sm text-slate-500">Policy settings are available to workspace members with configuration permission.</p>}

    {canDelegate && <section className={panel}>
      <h2 className="font-semibold">Temporary permission delegation</h2>
      <p className="text-sm text-slate-600">Grant a workspace member selected permissions for a limited period. Delegations expire automatically within 90 days and can be revoked early.</p>
      <form onSubmit={saveDelegation} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Active workspace member<select className={field + " mt-1"} required value={delegateMemberId} onChange={(event) => setDelegateMemberId(event.target.value)}><option value="">Choose member</option>{members.filter((member) => member.id !== user?.id).map((member) => <option key={member.id} value={member.id}>{member.name || member.email}</option>)}</select></label>
        <label className="text-sm font-medium">Expires at<input className={field + " mt-1"} type="datetime-local" required value={delegationExpiry} onChange={(event) => setDelegationExpiry(event.target.value)} /></label>
        <fieldset className="space-y-2 sm:col-span-2"><legend className="text-sm font-medium">Permissions to delegate</legend>
          {["approval.request", "approval.decide", "approval.read", "audit.read", "export.request", "fx.convert", "branch.read", "invoice.read", "invoice.create"].map((permission) => <label key={permission} className="mr-4 inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={delegationPermissions.includes(permission)} onChange={(event) => toggleDelegationPermission(permission, event.target.checked)} />{permission}</label>)}
        </fieldset>
        <div className="sm:col-span-2"><Button type="submit" disabled={Boolean(busy) || !delegateMemberId || !delegationPermissions.length}>{busy === "delegation" ? "Saving…" : "Create temporary delegation"}</Button></div>
      </form>
      <div className="divide-y">
        {delegations.map((delegation) => <div key={delegation.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <div><p className="font-medium">{delegation.delegate_name || delegation.delegate_email}</p><p className="text-slate-500">{(delegation.permission_keys || []).join(", ")} · expires {new Date(delegation.expires_at).toLocaleString()}{delegation.revoked_at ? " · revoked" : ""}</p></div>
          {!delegation.revoked_at && <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void revokeDelegation(delegation)}>Revoke</Button>}
        </div>)}
        {!delegations.length && <p className="py-2 text-sm text-slate-500">No temporary delegations configured.</p>}
      </div>
    </section>}

    <section className={panel}>
      <h2 className="font-semibold">Recent decisions</h2>
      {!history.length && <p className="text-sm text-slate-500">No completed requests in the latest queue window.</p>}
      {history.slice(0, 30).map((request) => <div key={request.id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm">
        <span>{request.action_type} · {request.entity_type}</span><span className="font-medium capitalize">{request.status}</span>
      </div>)}
    </section>
  </div>;
}
