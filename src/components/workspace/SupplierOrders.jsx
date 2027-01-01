import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import PublicWorkspaceAction from "./PublicWorkspaceAction";
import { formatMinorCurrency } from "@/global/money/format-minor-currency.js";

export default function SupplierOrders() {
  const { user, isLoadingAuth, isAuthenticated, logout } = useAuth();
  const [result, setResult] = useState(null);
  const [documents, setDocuments] = useState(null);
  const [download, setDownload] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!user?.id || !isAuthenticated) return;
    const controller = new AbortController();
    setResult(null);
    setDocuments(null);
    setDownload(null);
    supabase.rpc("main_workspace_supplier_portal_orders").abortSignal(controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult(value); });
    supabase.rpc("main_workspace_supplier_portal_documents").abortSignal(controller.signal)
      .then(value => { if (!controller.signal.aborted) setDocuments(value); });
    return () => controller.abort();
  }, [user?.id, isAuthenticated, retry]);

  async function openDocument(documentId) {
    setDownload({ id: documentId, pending: true });
    try {
      const { data, error } = await supabase.functions.invoke("workspace-stage3", {
        body: { action: "supplier.document.download", documentId },
      });
      if (error || !data?.signedUrl) throw new Error("Document unavailable");
      // Require a user click to open the short-lived URL.
      setDownload({ id: documentId, link: data.signedUrl });
    } catch {
      setDownload({ id: documentId, error: true });
    }
  }

  return <PublicWorkspaceAction title="Supplier purchase orders" wide>
    {isLoadingAuth ? <p role="status">Checking your account…</p> : !isAuthenticated ? <Link className="font-semibold text-[#123BB0] underline" to="/login?returnTo=%2Fsupplier-portal">Sign in with your verified supplier email</Link> : <>
      <button type="button" className="rounded-xl border px-3 text-sm font-semibold text-[#123BB0]" onClick={() => logout()}>Sign out</button>
      {!result && <p role="status">Loading your purchase orders…</p>}
      {result?.error && <p role="alert">Could not load purchase orders. <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
      {result?.data?.length === 0 && <p role="status">No purchase orders are shared with this account. Check that you signed in with the email address your buyer invited.</p>}
      {result?.data?.map(order => <article key={order.id} className="space-y-1 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm">
        <h2 className="font-semibold">{order.workspace_name}</h2>
        <p>{order.supplier_reference || order.id} · {order.supplier_name}</p>
        <p>{order.order_date} · {order.status.replaceAll("_", " ")}</p>
        <p>{order.expected_date ? `Expected ${order.expected_date} · ` : ""}{order.receipts} goods receipt(s) recorded</p>
        <p>{formatMinorCurrency(BigInt(order.subtotal_minor), { currencyCode: order.currency_code, locale: navigator.language || "en" })}</p>
      </article>)}
      <section className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50 p-4">
        <h2 className="font-semibold">Shared documents</h2>
        {!documents && <p role="status">Loading documents…</p>}
        {documents?.error && <p role="alert">Could not load shared documents. <button className="underline" type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
        {documents?.data?.length === 0 && <p>No files have been shared with this account.</p>}
        {documents?.data?.map(document => <article key={document.id} className="space-y-1 rounded-xl bg-white p-3">
          <p className="break-words font-semibold">{document.file_name}</p>
          <p className="text-sm">{document.workspace_name} · Version {document.version_number}</p>
          {download?.id === document.id && download.link ? <a className="inline-flex min-h-11 items-center font-semibold text-[#123BB0] underline" href={download.link}
            referrerPolicy="no-referrer" onClick={() => setDownload(null)}>Save file</a> : <button className="rounded-xl border px-3 font-semibold text-[#123BB0]" type="button"
            disabled={Boolean(download?.pending)} onClick={() => openDocument(document.id)}>{download?.id === document.id && download.pending ? "Checking access…" : "Prepare download"}</button>}
          {download?.id === document.id && download.error && <p role="alert">File could not be opened. Try again.</p>}
        </article>)}
      </section>
    </>}
  </PublicWorkspaceAction>;
}
