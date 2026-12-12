import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import PublicWorkspaceAction from "./PublicWorkspaceAction";
import { formatMinorCurrency } from "@/global/money/format-minor-currency.js";

export default function SupplierOrders() {
  const { user, isLoadingAuth, isAuthenticated, logout } = useAuth();
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!user?.id || !isAuthenticated) return;
    const controller = new AbortController();
    setResult(null);
    supabase.rpc("main_workspace_supplier_portal_orders").abortSignal(controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult(value); });
    return () => controller.abort();
  }, [user?.id, isAuthenticated, retry]);

  return <PublicWorkspaceAction title="Supplier purchase orders" wide>
    {isLoadingAuth ? <p role="status">Checking your account…</p> : !isAuthenticated ? <Link className="font-semibold text-[#123BB0] underline" to="/login?returnTo=%2Fsupplier-portal">Sign in with your verified supplier email</Link> : <>
      <button type="button" className="rounded-xl border px-3 text-sm font-semibold text-[#123BB0]" onClick={() => logout()}>Sign out</button>
      {!result && <p role="status">Loading your purchase orders…</p>}
      {result?.error && <p role="alert">Could not load purchase orders. <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
      {result?.data?.length === 0 && <p>No orders are shared with this approved supplier account.</p>}
      {result?.data?.map(order => <article key={order.id} className="space-y-1 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm">
        <h2 className="font-semibold">{order.workspace_name}</h2>
        <p>{order.supplier_reference || order.id} · {order.supplier_name}</p>
        <p>{order.order_date} · {order.status.replaceAll("_", " ")}</p>
        <p>{order.expected_date ? `Expected ${order.expected_date} · ` : ""}{order.receipts} goods receipt(s) recorded</p>
        <p>{formatMinorCurrency(BigInt(order.subtotal_minor), { currencyCode: order.currency_code, locale: navigator.language || "en" })}</p>
      </article>)}
    </>}
  </PublicWorkspaceAction>;
}
