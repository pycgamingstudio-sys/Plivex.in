import ManualPaymentLogs from "./ManualPaymentLogs";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CreditCard, RotateCcw } from "lucide-react";
import PageShell from "@/components/PageShell";
import { backend as db, supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { formatMoney, isSupportedCurrency } from "@/lib/currency";

export default function PaymentLogs() {
  const [manual, setManual] = useState(false);
  return <>
    <div className="flex flex-wrap gap-2 px-4 pt-3">{["Invoice ledger", "Manual logs"].map((label, i) => <button key={label} type="button" aria-pressed={manual === Boolean(i)} onClick={() => setManual(Boolean(i))} className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground">{label}</button>)}</div>
    {manual ? <ManualPaymentLogs /> : <InvoiceLedger />}
  </>;
}

function InvoiceLedger() {
  const { user } = useAuth();
  const workspaceId = user?.workspace_id;
  const canReverse = ["admin", "accountant"].includes(String(user?.role || "").toLowerCase());
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reverseDraft, setReverseDraft] = useState(null);

  const loadPayments = useCallback(async () => {
    const { data, error: loadError } = await db.functions.invoke("listInvoices", { limit: 1000 });
    if (loadError) throw loadError;
    const rows = Array.isArray(data?.invoices) ? data.invoices : [];
    const receipts = rows.flatMap((invoice) => {
      const invoiceReceipts = Array.isArray(invoice.main_workspace_invoice_payments) ? invoice.main_workspace_invoice_payments : [];
      const invoiceReversals = Array.isArray(invoice.main_workspace_invoice_payment_reversals) ? invoice.main_workspace_invoice_payment_reversals : [];
      const reversedByPayment = new Map();
      invoiceReversals.forEach((reversal) => reversedByPayment.set(reversal.payment_id,
        (reversedByPayment.get(reversal.payment_id) || 0) + Number(reversal.amount || 0)));
      return invoiceReceipts.map((payment) => ({
        ...payment, type: "receipt", invoiceNumber: invoice.number, clientName: invoice.client_name,
        currencyCode: payment.currency_code || invoice.currency,
        reversedAmount: reversedByPayment.get(payment.id) || 0,
        remainingReversible: Math.max(0, Number(payment.amount || 0) - (reversedByPayment.get(payment.id) || 0)),
      }));
    });
    const reversals = rows.flatMap((invoice) => (Array.isArray(invoice.main_workspace_invoice_payment_reversals) ? invoice.main_workspace_invoice_payment_reversals : [])
      .map((reversal) => ({
        ...reversal, type: "reversal", invoiceNumber: invoice.number, clientName: invoice.client_name,
        currencyCode: reversal.currency_code || invoice.currency,
      })));
    setPayments([...receipts, ...reversals].sort((a, b) =>
      String(b.payment_date || b.reversal_date || "").localeCompare(String(a.payment_date || a.reversal_date || ""))));
  }, []);

  useEffect(() => {
    let active = true;
    loadPayments().catch((failure) => { if (active) setError(failure?.message || "Could not load payment records."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadPayments]);

  const totals = useMemo(() => {
    const grouped = new Map();
    payments.forEach((entry) => {
      const currency = String(entry.currencyCode || "").toUpperCase();
      if (!isSupportedCurrency(currency)) return;
      const signed = Number(entry.amount || 0) * (entry.type === "reversal" ? -1 : 1);
      grouped.set(currency, (grouped.get(currency) || 0) + signed);
    });
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => formatMoney(amount, currency)).join(" · ") || "—";
  }, [payments]);

  const submitReversal = async (event) => {
    event.preventDefault();
    if (!reverseDraft || !workspaceId || !canReverse) return;
    setBusy(true); setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("main_workspace_reverse_invoice_payment", {
        p_workspace_id: workspaceId,
        p_payment_id: reverseDraft.paymentId,
        p_amount: Number(reverseDraft.amount),
        p_reversal_date: reverseDraft.date,
        p_reason: reverseDraft.reason.trim(),
        p_reference: reverseDraft.reference.trim(),
        p_idempotency_key: reverseDraft.idempotencyKey,
      });
      if (rpcError) throw rpcError;
      if (!data?.ok) throw new Error(data?.reason || "Payment reversal could not be recorded.");
      setReverseDraft(null);
      await loadPayments();
    } catch (failure) {
      setError(failure?.message || "Payment reversal could not be recorded.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell icon={CreditCard} title="Invoice payments" subtitle="Workspace payment ledger · recorded receipts, partial payments and audited reversals.">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Net received</p><p className="mt-1 text-lg font-bold">{totals}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Ledger entries</p><p className="mt-1 text-lg font-bold">{payments.length}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Currencies</p><p className="mt-1 text-lg font-bold">{new Set(payments.map((p) => p.currencyCode)).size}</p></div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {reverseDraft && (
        <form onSubmit={submitReversal} className="mt-4 space-y-3 rounded-xl border bg-card p-4">
          <div><p className="text-sm font-bold">Record payment reversal · {reverseDraft.invoiceNumber}</p><p className="text-xs text-muted-foreground">This records an audited ledger reversal. It does not send money or initiate a card/bank refund.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">Reversal amount
              <input required type="number" min="0.01" max={reverseDraft.maxAmount} step="0.01" value={reverseDraft.amount}
                onChange={(e) => setReverseDraft((v) => ({ ...v, amount: e.target.value }))} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"/>
            </label>
            <label className="text-xs font-semibold">Reversal date
              <input required type="date" value={reverseDraft.date} onChange={(e) => setReverseDraft((v) => ({ ...v, date: e.target.value }))}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"/>
            </label>
          </div>
          <label className="block text-xs font-semibold">Reason (required)
            <input required minLength={5} maxLength={1000} value={reverseDraft.reason}
              onChange={(e) => setReverseDraft((v) => ({ ...v, reason: e.target.value }))}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" placeholder="Explain why this receipt is being reversed"/>
          </label>
          <label className="block text-xs font-semibold">Refund / bank reference (optional)
            <input maxLength={120} value={reverseDraft.reference}
              onChange={(e) => setReverseDraft((v) => ({ ...v, reference: e.target.value }))}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" placeholder="External transaction reference"/>
          </label>
          <div className="flex flex-wrap gap-2"><button disabled={busy} className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? "Recording…" : "Record reversal"}</button><button type="button" disabled={busy} onClick={() => setReverseDraft(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold">Cancel</button></div>
        </form>
      )}
      {loading ? (
        <div className="mt-4 rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Loading workspace payment ledger…</div>
      ) : payments.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">No server-recorded invoice payments yet. Record a payment from its invoice in Sell → Invoices.</div>
      ) : (
        <div className="mt-4 divide-y rounded-xl border bg-card">
          {payments.map((entry) => {
            const currency = String(entry.currencyCode || "").toUpperCase();
            const value = Number(entry.amount || 0) * (entry.type === "reversal" ? -1 : 1);
            const amount = isSupportedCurrency(currency) ? formatMoney(Math.abs(value), currency) : `${Math.abs(value)} ${currency || "currency unavailable"}`;
            return (
              <div key={entry.type + "-" + entry.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><p className="text-[13px] font-bold">{entry.invoiceNumber || "Invoice"} · {entry.clientName || "Client"}</p>
                  <p className="text-[11px] text-muted-foreground">{entry.type === "reversal" ? entry.reversal_date : entry.payment_date} · {entry.type === "reversal" ? "Payment reversal" : String(entry.method || "").replaceAll("_", " ")}{entry.reference ? ` · ${entry.reference}` : ""}</p>
                  {entry.type === "reversal" && <p className="text-[11px] text-muted-foreground">{entry.reason}</p>}
                  {entry.type === "receipt" && entry.reversedAmount > 0 && <p className="text-[11px] text-muted-foreground">Reversed: {formatMoney(entry.reversedAmount, currency)} · Remaining reversible: {formatMoney(entry.remainingReversible, currency)}</p>}
                </div>
                <div className="flex items-center gap-3"><p className={`text-sm font-bold ${entry.type === "reversal" ? "text-rose-700" : "text-emerald-700"}`}>{entry.type === "reversal" ? "−" : "+"}{amount}</p>
                  {entry.type === "receipt" && canReverse && entry.remainingReversible > 0 && <button type="button" disabled={busy} onClick={() => setReverseDraft({
                    paymentId: entry.id, invoiceNumber: entry.invoiceNumber, maxAmount: entry.remainingReversible,
                    amount: entry.remainingReversible.toFixed(2), date: new Date().toISOString().slice(0, 10),
                    reason: "", reference: "", idempotencyKey: crypto.randomUUID(),
                  })} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold"><RotateCcw className="h-3.5 w-3.5"/>Reverse</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
