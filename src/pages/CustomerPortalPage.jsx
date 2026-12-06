import CustomerSupportPortal from "@/components/workspace/CustomerSupportPortal";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";

const money = (minor, currency) => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(minor || 0) / 100); }
  catch { return String(Number(minor || 0) / 100) + " " + currency; }
};
const date = (value) => value ? new Date(value + "T00:00:00").toLocaleDateString() : "—";
const panel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const button = "rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline = "rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function CustomerPortalPage() {
  const { user, logout } = useAuth();
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    const { data, error: rpcError } = await supabase.rpc("global_customer_portal_list_all");
    if (rpcError) throw rpcError;
    if (data?.ok === false) throw new Error(data.reason || "Customer portal access could not be verified.");
    setWorkspaces(data?.workspaces || []);
  }, []);

  useEffect(() => {
    let active = true;
    load().catch((e) => { if (active) setError(e.message || "Could not load your documents."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [load]);

  const respond = async (workspaceId, quotationId, response) => {
    setBusy(quotationId); setError(""); setNotice("");
    try {
      const { data, error: rpcError } = await supabase.rpc("global_customer_portal_respond_to_quotation", {
        p_workspace_id: workspaceId, p_quotation_id: quotationId, p_response: response, p_message: null,
      });
      if (rpcError) throw rpcError;
      if (data?.ok === false) throw new Error(data.reason || "Quotation response was not accepted.");
      setNotice(response === "accept" ? "Quotation accepted successfully." : "Quotation declined.");
      await load();
    } catch (e) { setError(e.message || "Could not submit your response."); }
    finally { setBusy(""); }
  };

  return (
    <main className="min-h-screen bg-[#F7F5FC] px-4 py-8 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.18em] text-violet-700">Plivex customer portal</div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Your business documents</h1>
            <p className="mt-1 text-sm text-slate-500">Signed in as {user?.email || "verified customer"}</p>
          </div>
          <button type="button" onClick={() => logout?.()} className={outline}>Sign out</button>
        </header>

        {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
        {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
        {loading ? <div className={panel}>Loading your documents…</div> :
          workspaces.length === 0 ? <div className={panel}>
            <h2 className="font-semibold">No customer portal access</h2>
            <p className="mt-2 text-sm text-slate-500">No business has granted document access to this verified account yet. Ask the business to connect your verified email to its customer record.</p>
          </div> :
          <div className="space-y-6">
            {workspaces.map((workspace) => {
              const docs = workspace.documents || {};
              const invoices = docs.invoices || [];
              const quotations = docs.quotations || [];
              return <section key={workspace.workspace_id + ":" + workspace.client_id} className="space-y-4">
                <h2 className="text-lg font-bold">{workspace.workspace_name}</h2>
                <CustomerSupportPortal key={workspace.client_id} portalWorkspace={workspace.workspace_id} clientId={workspace.client_id} />
                <div className={panel}>
                  <div className="mb-4 flex items-center justify-between"><h3 className="font-semibold">Invoices</h3><span className="text-xs text-slate-500">{invoices.length} records</span></div>
                  {invoices.length === 0 ? <p className="text-sm text-slate-500">No issued invoices yet.</p> :
                    <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="text-xs text-slate-500"><tr><th className="pb-2">Invoice</th><th className="pb-2">Issue date</th><th className="pb-2">Due date</th><th className="pb-2">Status</th><th className="pb-2 text-right">Total</th></tr></thead>
                      <tbody>{invoices.map((invoice) => <tr key={invoice.id} className="border-t border-slate-100">
                        <td className="py-3 font-semibold">{invoice.invoice_number}</td><td>{date(invoice.issue_date)}</td><td>{date(invoice.due_date)}</td>
                        <td><span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{invoice.status}</span></td>
                        <td className="text-right font-semibold tabular-nums">{money(invoice.total_minor, invoice.currency_code)}</td>
                      </tr>)}</tbody>
                    </table></div>}
                </div>
                <div className={panel}>
                  <div className="mb-4 flex items-center justify-between"><h3 className="font-semibold">Quotations</h3><span className="text-xs text-slate-500">{quotations.length} records</span></div>
                  {quotations.length === 0 ? <p className="text-sm text-slate-500">No shared quotations yet.</p> :
                    <div className="space-y-3">{quotations.map((quote) => <article key={quote.id} className="rounded-xl border border-slate-100 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div><div className="font-semibold">{quote.quotation_number}</div><div className="mt-1 text-xs text-slate-500">Valid until {date(quote.valid_until)} · {quote.status}</div></div>
                        <div className="font-bold tabular-nums">{money(quote.total_minor, quote.currency_code)}</div>
                      </div>
                      <div className="mt-3 space-y-1 text-sm text-slate-600">{(quote.items || []).map((item, i) =>
                        <div key={i} className="flex justify-between gap-3"><span>{item.description} × {item.quantity}</span><span>{money(item.line_total_minor, quote.currency_code)}</span></div>)}</div>
                      {quote.status === "sent" && <div className="mt-4 flex flex-wrap gap-2">
                        <button type="button" disabled={Boolean(busy)} onClick={() => respond(workspace.workspace_id, quote.id, "accept")} className={button}>{busy === quote.id ? "Submitting…" : "Accept quotation"}</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => respond(workspace.workspace_id, quote.id, "reject")} className={outline}>Decline</button>
                      </div>}
                    </article>)}</div>}
                </div>
              </section>;
            })}
          </div>}
      </div>
    </main>
  );
}
