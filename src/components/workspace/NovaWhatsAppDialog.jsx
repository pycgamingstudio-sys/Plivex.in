import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/api/backendClient";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const actionClass = "min-h-11 rounded-xl border border-blue-200 px-3 text-sm font-semibold text-[#123BB0] disabled:opacity-50";
const errors = {
  ACCESS_DENIED: "You do not have access to that workspace.",
  CHANNEL_DISABLED: "Nova on WhatsApp is currently paused.",
  CHANNEL_NOT_CONFIGURED: "WhatsApp setup is still pending.",
  PLAN_REQUIRED: "Nova on WhatsApp is unavailable on this workspace plan.",
  INVALID_DETAILS: "Check the draft details and the workspace currency before saving.",
  LEAD_NOT_UNIQUE: "Choose an exact lead in CRM to save this note.",
  PRODUCT_MISMATCH: "Enter an active product SKU in this workspace before saving the bill draft.",
  INVOICE_MISMATCH: "Enter an open invoice number in this workspace that matches the receipt currency and amount.",
  APPROVAL_UNAVAILABLE: "Could not submit the receipt. Check your permission and the invoice payment approval setup.",
  APPROVAL_REQUIRED: "This expense needs approval. Review it in Workspace Approvals.",
  POSSIBLE_DUPLICATE: "A matching expense already exists. Check it before saving.",
  DRAFT_UNAVAILABLE: "This draft has expired, was discarded, or is already saved.",
  FILE_UNAVAILABLE: "Could not retrieve the original file. It may have expired in WhatsApp.",
  LINK_EXPIRED: "This request has expired. Start a new connection.",
  NUMBER_ALREADY_LINKED: "This number is already linked to another Plivex account.",
};

export default function NovaWhatsAppDialog({ open, onOpenChange, workspaceId }) {
  const [workspace, setWorkspace] = useState(workspaceId);
  const [status, setStatus] = useState(null);
  const [consent, setConsent] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [edit, setEdit] = useState(null);
  const { confirm } = useBrandedDialog();

  const invoke = useCallback(async (operation, body = {}) => {
    const { data, error: issue } = await supabase.functions.invoke("workspace-platform", {
      body: { action: "nova.whatsapp." + operation, workspaceId: workspace, ...body },
    });
    if (issue || !data?.ok) throw new Error(errors[data?.error] || "Could not update WhatsApp. Please try again.");
    return data;
  }, [workspace]);

  useEffect(() => {
    if (!open || !workspace) return;
    let live = true;
    const refresh = () => invoke("status").then(data => { if (live) setStatus(data); })
      .catch(problem => { if (live) setError(problem.message); });
    void refresh();
    const timer = window.setInterval(refresh, 4000);
    return () => { live = false; window.clearInterval(timer); };
  }, [open, workspace, invoke]);

  async function act(operation, body, popup) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const data = await invoke(operation, body);
      if (data.url) {
        setUrl(data.url);
        if (popup) { popup.opener = null; popup.location.href = data.url; }
      }
      setStatus(await invoke("status"));
      if (["confirm", "unlink"].includes(operation)) setUrl("");
      if (["edit_draft", "cancel_draft", "confirm_draft"].includes(operation)) setEdit(null);
      if (operation === "confirm_draft") setSuccess(data.action === "request_receipt_approval" ? "Receipt approval requested. No payment has been recorded." : data.action === "create_purchase_bill_draft" ? "Purchase bill draft saved." : "Record saved and verified.");
      if (operation === "request_review") setSuccess("Approval requested. Review it in Workspace Approvals. No action has run.");
      if (operation === "edit_draft") setSuccess("Corrections saved to the draft.");
    } catch (problem) {
      popup?.close();
      setError(problem.message);
    } finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto rounded-2xl bg-white text-slate-950">
      <DialogTitle>Nova on WhatsApp</DialogTitle>
      <DialogDescription>Connect your WhatsApp number to your Plivex account for business tasks.</DialogDescription>
      {!status && !error && <p role="status">Checking your connection…</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-red-800">{error}</p>}
      {success && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
      {status && <>
        {status.workspaces?.length > 1 && <label className="text-sm">Workspace
          <select className="ml-2 min-h-11 rounded-xl border px-2" value={workspace} onChange={event => { setWorkspace(event.target.value); setStatus(null); setUrl(""); setEdit(null); }}>
            {status.workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {!status.enabled && <div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">WhatsApp configuration needs attention.</p>
          {status.configurationIssues?.length ? <>
            <p className="mt-1">Missing or disabled environment settings (names only; values are never shown):</p>
            <ul className="mt-1 list-disc pl-5">{status.configurationIssues.map(name => <li key={name} className="break-all font-mono">{name}</li>)}</ul>
          </> : <p className="mt-1">The current deployment does not provide configuration diagnostics yet. Refresh after the backend update.</p>}
        </div>}
        {status.connection?.state === "linked" && <p role="status">
          Connected to {status.connection.number}{status.connection.workspace_id !== workspace ? " in another workspace" : ""}.
          Confirm again by {new Date(status.connection.expires_at).toLocaleDateString()}.
        </p>}
        {status.connection?.state === "review" && <div className="space-y-2 rounded-2xl bg-blue-50 p-3">
          <p>Connect {status.connection.number}?</p>
          <button type="button" className={actionClass} disabled={busy || !status.enabled} onClick={() => act("confirm", { linkId: status.connection.id })}>Confirm number</button>
        </div>}
        {status.connection?.state === "waiting" && <p role="status">Send the prefilled message in WhatsApp. Then return here to confirm.</p>}
        <label className="flex items-start gap-2 rounded-2xl bg-blue-50 p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={consent} onChange={event => setConsent(event.target.checked)} />
          I consent to my WhatsApp messages passing through Meta’s servers. Uploaded business documents may be processed by the configured OCR provider.
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={actionClass} disabled={!status.enabled || !consent || busy} onClick={() => act("start", { consent: true }, window.open("", "_blank"))}>
            {status.connection ? "Start a new connection" : "Connect WhatsApp"}
          </button>
          {status.connection && <button type="button" className={actionClass} disabled={busy} onClick={() => act("unlink")}>Unlink</button>}
          {url && <a className={actionClass + " inline-flex items-center"} href={url} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
        </div>
        <p className="text-sm">Today · {status.messages}/{status.message_limit} messages · {status.media}/{status.media_limit} files{status.token_limit ? " · " + status.reserved_tokens + "/" + status.token_limit + " reserved tokens" : ""}</p>
        <section className="space-y-2" aria-label="WhatsApp drafts">
          <h3 className="font-semibold">Drafts to review</h3>
          {!status.drafts?.length && <p className="text-sm text-slate-600">No WhatsApp drafts.</p>}
          {status.drafts?.map(draft => <article key={draft.id} className="space-y-2 rounded-2xl border bg-slate-50 p-3">
            <h4 className="text-sm font-semibold">{draft.details.suggested_category || draft.details.category || "Task"}</h4>
            {Object.entries(draft.details).filter(([key, value]) => (value != null || edit?.id === draft.id) && key !== "lead_id").map(([key, value]) => <label className="block break-words text-sm" key={key}>
              <span className="capitalize">{key.replaceAll("_", " ")} </span>
              {edit?.id === draft.id && (!draft.details.operation || key === "reference") ? <input className="block min-h-11 w-full rounded-xl border px-2" value={String(edit.details[key] ?? "")}
                onChange={event => setEdit(current => ({ ...current, details: { ...current.details, [key]: event.target.value } }))} /> : String(value)}
            </label>)}
            <div className="flex flex-wrap gap-2">
              {edit?.id === draft.id ? <button type="button" className={actionClass} disabled={busy} onClick={() => act("edit_draft", { linkId: draft.id, changes: edit.details })}>Save corrections</button>
                : draft.kind !== "task" && <button type="button" className={actionClass} disabled={busy} onClick={() => setEdit({ id: draft.id, details: { ...draft.details } })}>Correct draft</button>}
              {draft.details.operation && edit?.id !== draft.id && <button type="button" className={actionClass}
                disabled={busy || !String(draft.details.reference || "").trim()}
                onClick={() => act("request_review", { linkId: draft.id })}>Request approval in Plivex</button>}
              {draft.action === "request_receipt_approval" && !draft.details.invoice_number && edit?.id !== draft.id &&
                <p className="w-full text-sm text-slate-600">Select Correct draft and enter the open invoice number to request approval.</p>}
              {draft.action === "create_purchase_bill_draft" && <p className="w-full text-sm text-slate-600">
                Enter the supplier invoice number, product SKU, quantity and tax amounts under Correct draft.
                For bills with multiple products or foreign currency, use Purchases.
              </p>}
              {draft.action && edit?.id !== draft.id && <button type="button" className={actionClass} disabled={busy || !status.enabled || (draft.action === "request_receipt_approval" && !draft.details.invoice_number)}
                onClick={() => act("confirm_draft", { linkId: draft.id })}>{draft.action === "request_receipt_approval" ? "Request receipt approval" : "Confirm and save"}</button>}
              {draft.kind === "document" && !draft.action && draft.details.suggested_category === "Receipt" &&
                <a className={actionClass + " inline-flex items-center"} href="/workspace/sales">Open Sales to match the invoice</a>}
              {draft.kind === "document" && draft.details.suggested_category === "Supplier bill" &&
                <a className={actionClass + " inline-flex items-center"} href="/workspace/purchase">Open Purchases to enter the bill</a>}
              {draft.saved_to_vault ? <span className="text-sm text-emerald-800">Saved to Document Vault</span> :
                draft.file_available && <button type="button" className={actionClass} disabled={busy || !status.enabled} onClick={async () => {
                  if (await confirm("Save the original file to the private Document Vault?", { title: "Save original document?", confirmLabel: "Save to Vault" })) act("save_file", { linkId: draft.id, consent: true });
                }}>Save original to Vault</button>}
              <button type="button" className={actionClass} disabled={busy} onClick={() => act("cancel_draft", { linkId: draft.id })}>Discard draft</button>
            </div>
          </article>)}
        </section>
      </>}
    </DialogContent>
  </Dialog>;
}
