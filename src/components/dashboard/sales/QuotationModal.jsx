import { useState } from "react";
import { ChevronDown, Paperclip, PenLine, X } from "lucide-react";
import { KEYS, genId, loadState } from "@/lib/stores";
import { inputCls, btnGhost } from "@/lib/ui";
import { money2, btnAccent } from "@/lib/dashboardData";
import DesignPicker from "@/components/invoice/DesignPicker";

const BANKS = ["HDFC Bank · 501000123456789", "ICICI Bank · 623400987654321", "State Bank of India · 30012345678901", "Axis Bank · 910000456789012"];

export default function QuotationModal({ onClose, onSave, currencyCode, countryCode, canPremiumDesigns, onLockedDesign }) {
  const isIndia = countryCode === "IN";
  const [form, setForm] = useState({ clientName: "", clientEmail: "", taxRate: isIndia ? 18 : 0, items: [{ id: "qi1", description: "", quantity: 1, rate: "" }], shipping: "", flatDiscount: "", pctDiscount: "", terms: "Payment due within 15 days of issue. Goods remain property of seller until paid in full.", bank: "", notes: "", attachmentName: "", signature: "" });
  const [adv, setAdv] = useState(false);
  const [selectedDesign, setSelectedDesign] = useState(() => loadState(KEYS.draft, {})?.design || "classic");
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setItem = (id, k, v) => setForm((f) => ({ ...f, items: f.items.map((i) => (i.id === id ? { ...i, [k]: v } : i)) }));
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, { id: `qi-${Date.now()}`, description: "", quantity: 1, rate: "" }] }));
  const removeItem = (id) => setForm((f) => ({ ...f, items: f.items.length > 1 ? f.items.filter((i) => i.id !== id) : f.items }));
  const onAttach = (e) => { const f = e.target.files?.[0]; if (f) set("attachmentName", f.name); };

  const subtotal = form.items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.rate) || 0), 0);
  const pctDisc = subtotal * (Number(form.pctDiscount) || 0) / 100;
  const flatDisc = Number(form.flatDiscount) || 0;
  const afterDisc = Math.max(0, subtotal - pctDisc - flatDisc);
  const tax = afterDisc * (Number(form.taxRate) || 0) / 100;
  const shipping = Number(form.shipping) || 0;
  const total = afterDisc + tax + shipping;

  const save = () => {
    if (!form.clientName.trim()) return;
    onSave({ id: genId("quo"), number: `QTN-${String(Date.now()).slice(-4)}`, clientName: form.clientName, clientEmail: form.clientEmail, date: new Date().toISOString().slice(0, 10), total, currency: currencyCode, status: "sent", taxRate: isIndia ? Number(form.taxRate) : 0, items: form.items, shipping, flatDiscount: flatDisc, pctDiscount: Number(form.pctDiscount) || 0, terms: form.terms, bank: form.bank, notes: form.notes, attachmentName: form.attachmentName, signature: form.signature, design: selectedDesign, business: loadState(KEYS.businessProfile, {}) || {} });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold text-slate-900">New quotation</h3><button onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>

        <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-[#6D28D9]">Basic details</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className="block text-[12px] font-semibold text-slate-500">Client name<input className={inputCls} value={form.clientName} onChange={(e) => set("clientName", e.target.value)} placeholder="Client name" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Client email<input className={inputCls} value={form.clientEmail} onChange={(e) => set("clientEmail", e.target.value)} placeholder="email@client.com" /></label>
        </div>

        <section className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#FCFBFE] p-3">
          <div className="mb-2"><p className="text-[12px] font-bold text-slate-800">Quotation design</p><p className="mt-0.5 text-[10px] text-slate-500">Choose the same professional layout system used by invoices.</p></div>
          <DesignPicker value={selectedDesign} onChange={setSelectedDesign} canPremium={canPremiumDesigns} onLocked={onLockedDesign} />
        </section>

        <div className="mt-3 rounded-xl border border-[#E5E7EB] p-3">
          <div className="hidden grid-cols-[1fr_56px_84px_28px] gap-2 px-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 sm:grid"><span>Description</span><span>Qty</span><span>Rate</span><span /></div>
          {form.items.map((it) => (
            <div key={it.id} className="mb-2 grid grid-cols-[1fr_56px_84px_28px] items-center gap-2">
              <input className={inputCls + " mt-0"} value={it.description} onChange={(e) => setItem(it.id, "description", e.target.value)} placeholder="Description" />
              <input type="number" className={inputCls + " mt-0"} value={it.quantity} onChange={(e) => setItem(it.id, "quantity", Number(e.target.value))} />
              <input type="number" className={inputCls + " mt-0"} value={it.rate} onChange={(e) => setItem(it.id, "rate", e.target.value)} placeholder="Rate" />
              <button onClick={() => removeItem(it.id)} className="rounded-md p-1.5 text-red-500 hover:bg-red-50"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          <button onClick={addItem} className="text-[11px] font-bold text-[#6D28D9] hover:underline">+ Add line</button>
        </div>

        {isIndia ? <label className="mt-3 block text-[12px] font-semibold text-slate-500">GST rate<select className={inputCls} value={form.taxRate} onChange={(e) => set("taxRate", e.target.value)}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select></label> : <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">Tax is left at zero until verified tax rules are available for your selected country. This quotation is not a tax invoice.</p>}

        <button onClick={() => setAdv((v) => !v)} className="mt-4 flex w-full items-center justify-between rounded-xl border border-[#E5E7EB] bg-slate-50 px-3 py-2.5 text-[12px] font-bold text-slate-700 hover:bg-slate-100">
          <span>Advanced details {adv ? "" : "(shipping, discounts, terms, bank, signature)"}</span>
          <ChevronDown className={`h-4 w-4 transition-transform ${adv ? "rotate-180" : ""}`} />
        </button>
        {adv && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E5E7EB] p-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-slate-500">Shipping / handling ({currencyCode})<input type="number" className={inputCls} value={form.shipping} onChange={(e) => set("shipping", e.target.value)} placeholder="0" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Flat discount ({currencyCode})<input type="number" className={inputCls} value={form.flatDiscount} onChange={(e) => set("flatDiscount", e.target.value)} placeholder="0" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Percentage discount (%)<input type="number" className={inputCls} value={form.pctDiscount} onChange={(e) => set("pctDiscount", e.target.value)} placeholder="0" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Bank account<select className={inputCls} value={form.bank} onChange={(e) => set("bank", e.target.value)}><option value="">Select account</option>{BANKS.map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
            <label className="block text-[12px] font-semibold text-slate-500 sm:col-span-2">Terms & conditions<textarea className={`${inputCls} min-h-[72px]`} value={form.terms} onChange={(e) => set("terms", e.target.value)} /></label>
            <label className="block text-[12px] font-semibold text-slate-500 sm:col-span-2">Notes<textarea className={`${inputCls} min-h-[56px]`} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional note for the client" /></label>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#E5E7EB] px-3 py-2 text-[11px] font-semibold text-slate-500 hover:border-[#6D28D9] hover:text-[#6D28D9]"><Paperclip className="h-3.5 w-3.5" />{form.attachmentName || "Add attachment"}<input type="file" className="hidden" onChange={onAttach} /></label>
            <label className="flex items-center gap-2 rounded-lg border border-dashed border-[#E5E7EB] px-3 py-2 text-[11px] font-semibold text-slate-500"><PenLine className="h-3.5 w-3.5" />Signature<input className="flex-1 bg-transparent text-[11px] font-medium text-slate-700" value={form.signature} onChange={(e) => set("signature", e.target.value)} placeholder="Type signature" /></label>
          </div>
        )}

        <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-[12px]">
          <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{money2(subtotal, currencyCode)}</span></div>
          {(pctDisc > 0 || flatDisc > 0) && <div className="flex justify-between text-slate-500"><span>Discount</span><span>-{money2(pctDisc + flatDisc, currencyCode)}</span></div>}
          <div className="flex justify-between text-slate-500"><span>{isIndia ? `GST (${form.taxRate}%)` : "Tax (not calculated)"}</span><span>{money2(tax, currencyCode)}</span></div>
          {shipping > 0 && <div className="flex justify-between text-slate-500"><span>Shipping</span><span>{money2(shipping, currencyCode)}</span></div>}
          <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold"><span className="text-slate-700">Total</span><span className="text-[#6D28D9]">{money2(total, currencyCode)}</span></div>
        </div>
        <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className={btnGhost}>Cancel</button><button onClick={save} className={btnAccent}>Save quotation</button></div>
      </div>
    </div>
  );
}
