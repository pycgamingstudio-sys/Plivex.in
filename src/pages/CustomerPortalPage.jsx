import { Link } from "react-router-dom";
import CustomerSupportPortal from "@/components/workspace/CustomerSupportPortal";
import CustomerDistributorRFQ from "@/components/workspace/CustomerDistributorRFQ";
import CustomerReturnStatus from "@/components/workspace/CustomerReturnStatus";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";

import { formatMinorCurrency } from "@/global/money/format-minor-currency.js";

const money = (minor, currencyCode) => {
  try { return formatMinorCurrency(typeof minor === "string" ? BigInt(minor) : (minor ?? 0), { currencyCode, locale: navigator.language || "en" }); }
  catch { return String(minor ?? 0) + " " + currencyCode + " (minor units)"; }
};
const statusColor = {
  paid: "bg-emerald-100 text-emerald-800",
  overdue: "bg-red-100 text-red-800",
  issued: "bg-amber-100 text-amber-800",
  partially_paid: "bg-amber-100 text-amber-800",
};
const date = (value) => value ? new Date(value + "T00:00:00").toLocaleDateString() : "—";
const panel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const button = "min-h-11 rounded-xl bg-[#123BB0] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline = "min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function CustomerPortalPage() {
  const { user, isAuthenticated, logout } = useAuth();
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [emailVerified, setEmailVerified] = useState(null);
  const [authEmail, setAuthEmail] = useState("");
  const [quoteMessages, setQuoteMessages] = useState({});

  const load = useCallback(async () => {
    setError("");
    const { data, error: rpcError } = await supabase.rpc("global_customer_portal_list_all");
    if (rpcError) throw rpcError;
    if (data?.ok === false) throw new Error(data.reason || "Customer portal access could not be verified.");
    setWorkspaces(data?.workspaces || []);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    supabase.auth.getUser().then(async ({ data, error: authError }) => {
      if (authError) throw authError;
      if (!active) return;
      const authUser = data?.user;
      const verified = Boolean(authUser?.email_confirmed_at);
      setAuthEmail(authUser?.email || user?.email || "");
      setEmailVerified(verified);
      if (!verified) {
        setWorkspaces([]);
        setError("Verify this sign-in email before accessing shared business documents.");
        setLoading(false);
        return;
      }
      await load();
    }).catch((e) => { if (active) setError(e.message || "Could not verify your sign-in email."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [load, isAuthenticated, user?.email]);

  const respond = async (workspaceId, quotationId, response, message = "") => {
    setBusy(quotationId); setError(""); setNotice("");
    try {
      const { data, error: rpcError } = await supabase.rpc("global_customer_portal_respond_to_quotation", {
        p_workspace_id: workspaceId, p_quotation_id: quotationId, p_response: response, p_message: message.trim() || null,
      });
      if (rpcError) throw rpcError;
      if (data?.ok === false) throw new Error(data.reason || "Quotation response was not accepted.");
      setNotice(response === "accept" ? "Quotation accepted successfully." : "Quotation declined.");
      await load();
    } catch (e) { setError(e.message || "Could not submit your response."); }
    finally { setBusy(""); }
  };

  return (
    <main className="min-h-screen bg-[#f4f7fd] px-4 py-8 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.18em] text-[#123BB0]">Plivex customer portal</div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Your business documents</h1>
            {isAuthenticated && <p className="mt-1 text-sm text-slate-600">Signed in account: <strong>{authEmail || user?.email || "Email unavailable"}</strong> · <span className={emailVerified ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>{emailVerified ? "Verified email" : emailVerified === false ? "Email not verified" : "Checking verification"}</span></p>}
          </div>
          {isAuthenticated && <div className="flex flex-wrap items-center gap-2">
            {user?.workspace_id ? <Link to="/workspace/dashboard" className={outline}>← Return to workspace</Link> : <Link to="/" className={outline}>← Back to Plivex</Link>}
            <button type="button" onClick={() => logout?.()} className={outline}>Sign out</button>
          </div>}
        </header>

        {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
        {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
        {!isAuthenticated ? <div className={panel}><Link className="font-semibold text-[#123BB0] underline" to="/login?returnTo=%2Fcustomer-portal">Sign in with your verified customer email</Link></div> : emailVerified === false ? <div className={panel}><h2 className="font-semibold">Verify your email</h2><p className="mt-2 text-sm text-slate-600">Confirm {authEmail || user?.email || "your sign-in email"} before viewing shared documents. After verification, sign in again to refresh your access.</p></div> : loading || emailVerified === null ? <div role="status" className={panel}>Checking your verified email and loading documents…</div> :
          workspaces.length === 0 ? <div className={panel}>
            <h2 className="font-semibold">No customer portal access</h2>
            <p className="mt-2 text-sm text-slate-500">No active business document-access grant was found for <strong>{authEmail || user?.email || "this account"}</strong>. Ask the workspace administrator to connect this verified email to the correct customer record.</p>
            <div className="mt-3 flex flex-wrap gap-2">{user?.workspace_id && <Link to="/client-database" className={outline}>Workspace admin: open Clients</Link>}{user?.workspace_id ? <Link to="/workspace/dashboard" className={outline}>Return to workspace</Link> : <Link to="/" className={outline}>Back to Plivex</Link>}</div>
          </div> :
          <div className="space-y-6">
            {workspaces.map((workspace) => {
              const docs = workspace.documents || {};
              const invoices = docs.invoices || [];
              const quotations = docs.quotations || [];
              return <section key={workspace.workspace_id + ":" + workspace.client_id} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{workspace.workspace_name}</h2><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Access granted to {authEmail || user?.email}</span></div>
                <CustomerSupportPortal key={workspace.client_id} portalWorkspace={workspace.workspace_id} clientId={workspace.client_id} />
                <CustomerDistributorRFQ key={"distributor-"+workspace.client_id} portalWorkspace={workspace.workspace_id} />
                <CustomerReturnStatus key={"returns-"+workspace.client_id} portalWorkspace={workspace.workspace_id} />
                <div className={panel}>
                  <div className="mb-4 flex items-center justify-between"><h3 className="font-semibold">Invoices</h3><span className="text-xs text-slate-500">{invoices.length} records</span></div>
                  {invoices.length === 0 ? <p className="text-sm text-slate-500">No issued invoices yet.</p> :
                    <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="text-xs text-slate-500"><tr><th className="pb-2">Invoice</th><th className="pb-2">Issue date</th><th className="pb-2">Due date</th><th className="pb-2">Status</th><th className="pb-2 text-right">Total</th><th className="pb-2 text-right">Paid</th><th className="pb-2 text-right">Outstanding</th></tr></thead>
                      <tbody>{invoices.map((invoice) => <tr key={invoice.id} className="border-t border-slate-100">
                        <td className="py-3 font-semibold">{invoice.invoice_number}</td><td>{date(invoice.issue_date)}</td><td>{date(invoice.due_date)}</td>
                        <td><span className={"rounded-full px-2 py-1 text-xs " + (statusColor[invoice.status] || "bg-slate-100")}>{invoice.status.replaceAll("_", " ")}</span></td>
                        <td className="text-right font-semibold tabular-nums">{money(invoice.total_minor, invoice.currency_code)}</td>
                        <td className="text-right tabular-nums">{money(invoice.amount_paid_minor, invoice.currency_code)}</td><td className="text-right font-semibold tabular-nums">{money((BigInt(invoice.total_minor ?? 0) - BigInt(invoice.amount_paid_minor ?? 0)) > 0n ? BigInt(invoice.total_minor ?? 0) - BigInt(invoice.amount_paid_minor ?? 0) : 0n, invoice.currency_code)}</td>
                      </tr>)}</tbody>
                    </table></div>}
                </div>
                {Boolean(docs.contracts?.length) && <div className={panel}>
                  <h3 className="font-semibold">Contracts</h3>
                  <ul className="mt-2 space-y-2">
                    {docs.contracts.map(contract => <li className="rounded-xl bg-blue-50 p-3 text-sm" key={contract.id}>
                      <strong>{contract.title}</strong> · Version {contract.revision} · {contract.status}
                      {contract.status === "pending" && <p>Use the signing link from the business before {new Date(contract.expires_at).toLocaleString()}.</p>}
                    </li>)}
                  </ul>
                </div>}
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
                      {quote.status === "sent" && <div className="mt-4 space-y-2">
                        <label className="block text-xs font-medium text-slate-600">Message to the business (optional)
                          <textarea value={quoteMessages[quote.id] || ""} onChange={(event) => setQuoteMessages((current) => ({ ...current, [quote.id]: event.target.value }))} maxLength={2000} rows={2} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 p-3 text-sm" placeholder="Add a note with your decision…" />
                        </label>
                        <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={Boolean(busy)} onClick={() => respond(workspace.workspace_id, quote.id, "accept", quoteMessages[quote.id] || "")} className={button}>{busy === quote.id ? "Submitting…" : "Accept quotation"}</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => respond(workspace.workspace_id, quote.id, "reject", quoteMessages[quote.id] || "")} className={outline}>Decline</button>
                        </div>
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
