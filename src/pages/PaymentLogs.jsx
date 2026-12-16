import { useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { formatMoney, isSupportedCurrency } from "@/lib/currency";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { CreditCard, Plus, Trash2, X } from "lucide-react";
import PageShell from "@/components/PageShell";
import { KEYS, loadList, saveList, genId } from "@/lib/stores";
import { inputCls, btnPrimary, btnGhost } from "@/lib/ui";

const STATUS = { paid: "bg-emerald-100 text-emerald-700", pending: "bg-amber-100 text-amber-700", failed: "bg-red-100 text-red-700" };
const blank = { invoiceNumber: "", client: "", amount: "", status: "pending", date: new Date().toISOString().slice(0, 10) };

function Stat({ label, value, tone }) {
  const tones = { emerald: "text-emerald-600", amber: "text-amber-600", red: "text-red-600" };
  return <div className="rounded-xl border bg-card p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className={`mt-1 text-[20px] font-bold ${tones[tone]}`}>{value}</p></div>;
}

export default function PaymentLogs() {
  const { user } = useAuth();
  const currencyCode = isSupportedCurrency(user?.currency_code) ? user.currency_code : "INR";
  const money = (value, currency = currencyCode) => formatMoney(Number(value) || 0, currency);
  const [logs, setLogs] = useState(() => loadList(KEYS.paymentLogs));
  const [invoicePayments, setInvoicePayments] = useState([]);
  const [invoicePaymentsLoading, setInvoicePaymentsLoading] = useState(true);
  const [invoicePaymentsError, setInvoicePaymentsError] = useState("");

  useEffect(() => {
    let active = true;
    if (!user?.workspace_id) { setInvoicePayments([]); setInvoicePaymentsLoading(false); return () => { active = false; }; }
    setInvoicePaymentsLoading(true);
    setInvoicePaymentsError("");
    supabase.from("invoice_payments")
      .select("id,invoice_id,amount_minor,currency_code,payment_date,method,reference,notes,invoice:invoices(number,client_name)")
      .eq("workspace_id", user.workspace_id)
      .order("payment_date", { ascending: false })
      .then(({ data, error }) => {
        if (!active) return;
        setInvoicePaymentsLoading(false);
        if (error) { setInvoicePaymentsError(error.message || "Recorded invoice payments could not be loaded."); return; }
        setInvoicePaymentsError("");
        setInvoicePayments(Array.isArray(data) ? data : []);
      });
    return () => { active = false; };
  }, [user?.workspace_id]);

  const invoicePaymentTotals = invoicePayments.reduce((totals, payment) => {
    const currency = String(payment.currency_code || "").toUpperCase();
    if (/^[A-Z]{3}$/.test(currency)) totals.set(currency, (totals.get(currency) || 0) + Number(payment.amount_minor || 0) / 100);
    return totals;
  }, new Map());
  const invoicePaymentSummary = [...invoicePaymentTotals.entries()]
    .map(([currency, amount]) => money(amount, currency)).join(" · ");
  const [adding, setAdding] = useState(false);
  const persist = (next) => { setLogs(next); saveList(KEYS.paymentLogs, next); };
  const remove = (id) => persist(logs.filter((l) => l.id !== id));
  const cycle = (id, s) => persist(logs.map((l) => (l.id === id ? { ...l, status: s } : l)));
  const stats = {
    paid: logs.filter((l) => l.status === "paid").reduce((s, l) => s + Number(l.amount || 0), 0),
    pending: logs.filter((l) => l.status === "pending").length,
    failed: logs.filter((l) => l.status === "failed").length,
  };

  return (
    <PageShell icon={CreditCard} title="Payment logs" subtitle="Verified invoice payments plus legacy device-local notes." action={<button onClick={() => setAdding(true)} className={btnPrimary}><Plus className="h-3.5 w-3.5" />Add manual note</button>}>
      <section className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-bold text-foreground">Recorded invoice payments</h2>
            <p className="mt-1 text-[11px] text-muted-foreground">Server-backed payments linked to issued Main Workspace invoices.</p>
          </div>
          <p className="text-[12px] font-bold text-emerald-700">{invoicePaymentSummary || money(0)}</p>
        </div>
        {invoicePaymentsLoading ? <p className="mt-4 text-[12px] text-muted-foreground">Loading recorded payments…</p>
          : invoicePaymentsError ? <p role="alert" className="mt-4 text-[12px] text-destructive">{invoicePaymentsError}</p>
          : invoicePayments.length === 0 ? <p className="mt-4 text-[12px] text-muted-foreground">No invoice payments have been recorded yet. Record one from Sales → Invoices.</p>
          : <div className="mt-3 divide-y">
            {invoicePayments.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-[13px] font-bold">{payment.invoice?.number || "Invoice"} · {payment.invoice?.client_name || "Client"}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{payment.payment_date} · {payment.method || "—"}{payment.reference ? " · " + payment.reference : ""}</p>
                </div>
                <p className="text-[14px] font-bold text-emerald-700">{money(Number(payment.amount_minor || 0) / 100, payment.currency_code)}</p>
              </div>
            ))}
          </div>}
      </section>
      <section className="space-y-3">
        <div>
          <h2 className="text-[14px] font-bold text-foreground">Manual payment notes</h2>
          <p className="mt-1 text-[11px] text-muted-foreground">Legacy device-local notes only. They do not change an invoice balance or payment status.</p>
        </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Manual received" value={money(stats.paid)} tone="emerald" />
        <Stat label="Manual pending" value={stats.pending} tone="amber" />
        <Stat label="Manual failed" value={stats.failed} tone="red" />
      </div>
      {logs.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-10 text-center text-[13px] text-muted-foreground">No manual notes logged yet.</div>
      ) : (
        <div className="rounded-xl border bg-card divide-y">
          {logs.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div><p className="text-[13px] font-bold">{l.invoiceNumber || "INV"} · {l.client || "Client"}</p><p className="text-[11px] text-muted-foreground">{l.date}</p></div>
              <div className="flex items-center gap-3">
                <p className="text-[14px] font-bold">{money(l.amount, l.currency || currencyCode)}</p>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${STATUS[l.status]}`}>{l.status}</span>
                <select value={l.status} onChange={(e) => cycle(l.id, e.target.value)} className="rounded-md border bg-background px-2 py-1 text-[11px]"><option value="paid">paid</option><option value="pending">pending</option><option value="failed">failed</option></select>
                <button onClick={() => remove(l.id)} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10" aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {adding && <LogModal onClose={() => setAdding(false)} onSave={(entry) => { persist([{ ...entry, id: genId("pay"), amount: Number(entry.amount) || 0, currency: currencyCode }, ...logs]); setAdding(false); }} />}
      </section>
    </PageShell>
  );
}

function LogModal({ onClose, onSave }) {
  const [form, setForm] = useState(blank);
  const dialogRef = useDialogA11y(true, onClose);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="payment-log-dialog-title" tabIndex={-1} className="max-h-[min(88dvh,700px)] w-full max-w-[440px] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-5 text-card-foreground shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 id="payment-log-dialog-title" className="text-lg font-bold">Add manual payment note</h3><button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 grid gap-3">
          <label className="block text-[12px] font-semibold text-muted-foreground">Invoice no.<input className={inputCls} value={form.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} placeholder="INV-0001" /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Client<input className={inputCls} value={form.client} onChange={(e) => set("client", e.target.value)} placeholder="Client name" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-muted-foreground">Amount ({currencyCode})<input type="number" className={inputCls} value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00" /></label>
            <label className="block text-[12px] font-semibold text-muted-foreground">Status<select className={inputCls} value={form.status} onChange={(e) => set("status", e.target.value)}><option value="paid">paid</option><option value="pending">pending</option><option value="failed">failed</option></select></label>
          </div>
          <label className="block text-[12px] font-semibold text-muted-foreground">Date<input type="date" className={inputCls} value={form.date} onChange={(e) => set("date", e.target.value)} /></label>
        </div>
        <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className={btnGhost}>Cancel</button><button onClick={() => onSave(form)} className={btnPrimary}>Save note</button></div>
      </div>
    </div>
  );
}