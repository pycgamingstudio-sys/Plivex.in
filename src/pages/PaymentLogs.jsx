import { useEffect, useMemo, useState } from "react";
import { CreditCard } from "lucide-react";
import PageShell from "@/components/PageShell";
import { backend as db } from "@/api/backendClient";
import { formatMoney, isSupportedCurrency } from "@/lib/currency";

export default function PaymentLogs() {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    db.functions.invoke("listInvoices", { limit: 1000 })
      .then(({ data }) => {
        if (!active) return;
        const rows = Array.isArray(data?.invoices) ? data.invoices : [];
        setPayments(rows.flatMap((invoice) => (Array.isArray(invoice.main_workspace_invoice_payments) ? invoice.main_workspace_invoice_payments : [])
          .map((payment) => ({
            ...payment, invoiceNumber: invoice.number, clientName: invoice.client_name,
            currencyCode: payment.currency_code || invoice.currency,
          })))
          .sort((a, b) => String(b.payment_date || "").localeCompare(String(a.payment_date || ""))));
      })
      .catch((failure) => { if (active) setError(failure?.message || "Could not load payment records."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const totals = useMemo(() => {
    const grouped = new Map();
    payments.forEach((payment) => {
      const currency = String(payment.currencyCode || "").toUpperCase();
      if (!isSupportedCurrency(currency)) return;
      grouped.set(currency, (grouped.get(currency) || 0) + Number(payment.amount || 0));
    });
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => formatMoney(amount, currency)).join(" · ") || "—";
  }, [payments]);

  return (
    <PageShell icon={CreditCard} title="Invoice payments" subtitle="Workspace payment ledger · recorded receipts and partial payments.">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Received</p><p className="mt-1 text-lg font-bold">{totals}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Payment entries</p><p className="mt-1 text-lg font-bold">{payments.length}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Currencies</p><p className="mt-1 text-lg font-bold">{new Set(payments.map((p) => p.currencyCode)).size}</p></div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? (
        <div className="mt-4 rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Loading workspace payment ledger…</div>
      ) : payments.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">No server-recorded invoice payments yet. Record a payment from its invoice in Sell → Invoices.</div>
      ) : (
        <div className="mt-4 divide-y rounded-xl border bg-card">
          {payments.map((payment) => {
            const currency = String(payment.currencyCode || "").toUpperCase();
            const amount = isSupportedCurrency(currency) ? formatMoney(payment.amount, currency) : `${payment.amount} ${currency || "currency unavailable"}`;
            return (
              <div key={payment.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><p className="text-[13px] font-bold">{payment.invoiceNumber || "Invoice"} · {payment.clientName || "Client"}</p><p className="text-[11px] text-muted-foreground">{payment.payment_date} · {String(payment.method || "").replaceAll("_", " ")}{payment.reference ? ` · ${payment.reference}` : ""}</p></div>
                <p className="text-sm font-bold text-emerald-700">{amount}</p>
              </div>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
