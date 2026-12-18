import { useBrandedDialog } from "@/components/ui/branded-dialog";
import { useState } from "react";
import { useAuth } from "@/lib/AuthContext";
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
  const [adding, setAdding] = useState(false);
  const persist = (next) => { setLogs(next); saveList(KEYS.paymentLogs, next); };
  const { confirm } = useBrandedDialog();
  const remove = async (log) => {
    const amount = money(log.amount, log.currency || currencyCode);
    if (await confirm(`Delete the ${amount} payment log for ${log.invoiceNumber || log.client || "this payment"}?`, {
      title: "Delete payment log?", confirmLabel: "Delete log", destructive: true,
    })) persist(logs.filter((entry) => entry.id !== log.id));
  };
  const cycle = (id, s) => persist(logs.map((l) => (l.id === id ? { ...l, status: s } : l)));
  const stats = {
    paid: logs.filter((l) => l.status === "paid").reduce((s, l) => s + Number(l.amount || 0), 0),
    pending: logs.filter((l) => l.status === "pending").length,
    failed: logs.filter((l) => l.status === "failed").length,
  };

  return (
    <PageShell icon={CreditCard} title="Payment logs" subtitle="Manual entries are separate from the invoice ledger and do not settle invoices." action={<button onClick={() => setAdding(true)} className={btnPrimary}><Plus className="h-3.5 w-3.5" />Log payment</button>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Received" value={money(stats.paid)} tone="emerald" />
        <Stat label="Pending" value={stats.pending} tone="amber" />
        <Stat label="Failed" value={stats.failed} tone="red" />
      </div>
      {logs.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-10 text-center text-[13px] text-muted-foreground">No payments logged yet.</div>
      ) : (
        <div className="rounded-xl border bg-card divide-y">
          {logs.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div><p className="text-[13px] font-bold">{l.invoiceNumber || "INV"} · {l.client || "Client"}</p><p className="text-[11px] text-muted-foreground">{l.date}</p></div>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-[14px] font-bold">{money(l.amount, l.currency || currencyCode)}</p>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${STATUS[l.status]}`}>{l.status}</span>
                <select aria-label={`Payment status for ${l.invoiceNumber || l.client || "payment"}`} value={l.status} onChange={(e) => cycle(l.id, e.target.value)} className="rounded-md border bg-background px-2 py-1 text-[11px]"><option value="paid">paid</option><option value="pending">pending</option><option value="failed">failed</option></select>
                <button onClick={() => remove(l)} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10" aria-label="Delete payment log"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {adding && <LogModal currencyCode={currencyCode} onClose={() => setAdding(false)} onSave={(entry) => { persist([{ ...entry, id: genId("pay"), amount: Number(entry.amount), currency: currencyCode }, ...logs]); setAdding(false); }} />}
    </PageShell>
  );
}

function LogModal({ currencyCode, onClose, onSave }) {
  const [form, setForm] = useState(blank);
  const dialogRef = useDialogA11y(true, onClose);
  const [error, setError] = useState("");
  const set = (k, v) => {
    setError("");
    setForm((f) => ({ ...f, [k]: v }));
  };
  const save = () => {
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2)) !== amount) {
      return setError("Enter an amount greater than zero with up to two decimal places.");
    }
    if (!form.date) return setError("Choose a payment date.");
    onSave({ ...form, invoiceNumber: form.invoiceNumber.trim(), client: form.client.trim() });
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="payment-log-dialog-title" tabIndex={-1} className="max-h-[min(88dvh,700px)] w-full max-w-[440px] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-5 text-card-foreground shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 id="payment-log-dialog-title" className="text-lg font-bold">Log a payment</h3><button aria-label="Close" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 grid gap-3">
          <label className="block text-[12px] font-semibold text-muted-foreground">Invoice no.<input className={inputCls} value={form.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} placeholder="INV-0001" /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Client<input className={inputCls} value={form.client} onChange={(e) => set("client", e.target.value)} placeholder="Client name" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-muted-foreground">Amount ({currencyCode})<input type="number" min="0.01" step="0.01" className={inputCls} value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00" /></label>
            <label className="block text-[12px] font-semibold text-muted-foreground">Status<select className={inputCls} value={form.status} onChange={(e) => set("status", e.target.value)}><option value="paid">paid</option><option value="pending">pending</option><option value="failed">failed</option></select></label>
          </div>
          <label className="block text-[12px] font-semibold text-muted-foreground">Date<input type="date" className={inputCls} value={form.date} onChange={(e) => set("date", e.target.value)} /></label>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className={btnGhost}>Cancel</button><button onClick={save} className={btnPrimary}>Save log</button></div>
      </div>
    </div>
  );
}