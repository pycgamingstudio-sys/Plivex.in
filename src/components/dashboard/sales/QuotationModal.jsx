import { getTaxInvoiceFormat } from "@/global/tax/tax-invoice-formats.js";
import { quoteAmounts } from "@/lib/quoteAmounts";
import { useState } from "react";
import { ChevronDown, Paperclip, PenLine, X } from "lucide-react";
import { KEYS, genId, loadList, loadState } from "@/lib/stores";
import { inputCls, btnGhost } from "@/lib/ui";
import { money2, btnAccent } from "@/lib/dashboardData";
import { supabase } from "@/api/backendClient";
import DesignPicker from "@/components/invoice/DesignPicker";


export default function QuotationModal({ onClose, onSave, workspaceId, currencyCode, countryCode, canPremiumDesigns, onLockedDesign, initialClient = null }) {
  const taxName = getTaxInvoiceFormat(countryCode)?.taxLabel || "Tax";
  const isIndia = countryCode === "IN";
  const [catalogProducts] = useState(() => loadList(KEYS.stock));
  const [catalogServices] = useState(() => loadList(KEYS.services));
  const [form, setForm] = useState(() => ({ clientName: initialClient?.name || "", clientEmail: initialClient?.email || "", taxRate: isIndia ? 18 : 0, items: [{ id: "qi1", description: "", quantity: 1, rate: "" }], shipping: "", flatDiscount: "", pctDiscount: "", terms: "Payment due within 15 days of issue. Goods remain property of seller until paid in full.", bank: "", notes: "", attachmentName: "", signature: "" }));
  const [adv, setAdv] = useState(false);
  const [taxMode, setTaxMode] = useState(() => {
    const profile = loadState(KEYS.businessProfile, {});
    return (isIndia ? profile.gstin?.trim() : profile.registrationStatus === "registered") ? "published" : "no_tax";
  });
  const [destination, setDestination] = useState("");
  const [supply, setSupply] = useState("");
  const [taxCity, setTaxCity] = useState("");
  const [taxCounty, setTaxCounty] = useState("");
  const [taxPostalCode, setTaxPostalCode] = useState("");
  const [collectionAttested, setCollectionAttested] = useState(false);
  const [nexusConfirmed, setNexusConfirmed] = useState(false);
  const [productTaxabilityConfirmed, setProductTaxabilityConfirmed] = useState(false);
  const [pricing, setPricing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const regional = ["US", "CA"].includes(countryCode);
  const [selectedDesign, setSelectedDesign] = useState(() => loadState(KEYS.draft, {})?.design || "classic");
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setItem = (id, k, v) => setForm((f) => ({ ...f, items: f.items.map((i) => (i.id === id ? { ...i, [k]: v, ...(k === "description" || k === "rate" ? { catalogRef: null, catalogType: null } : {}) } : i)) }));
  const selectCatalogItem = (lineId, selection) => {
    if (!selection) {
      setForm((current) => ({ ...current, items: current.items.map((line) => line.id === lineId ? { ...line, catalogRef: null, catalogType: null } : line) }));
      return;
    }
    const [type, recordId] = String(selection).split(":");
    const record = type === "stock" ? catalogProducts.find((item) => item.id === recordId) : type === "service" ? catalogServices.find((item) => item.id === recordId) : null;
    if (!record) return;
    const price = type === "stock" ? record.price : record.rate;
    setForm((current) => ({ ...current, items: current.items.map((line) => line.id === lineId
      ? { ...line, description: record.variantLabel ? `${record.name} · ${record.variantLabel}` : record.name, rate: String(price ?? 0), catalogRef: record.id, catalogType: type }
      : line) }));
  };
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, { id: `qi-${Date.now()}`, description: "", quantity: 1, rate: "", catalogRef: null, catalogType: null }] }));
  const removeItem = (id) => setForm((f) => ({ ...f, items: f.items.length > 1 ? f.items.filter((i) => i.id !== id) : f.items }));
  const onAttach = (e) => { const f = e.target.files?.[0]; if (f) set("attachmentName", f.name); };

  const pricingKey = JSON.stringify([taxMode, workspaceId, countryCode, currencyCode, form.items,
    form.taxRate, form.pctDiscount, form.flatDiscount, form.shipping, destination, supply, taxCity, taxCounty, taxPostalCode, collectionAttested, nexusConfirmed, productTaxabilityConfirmed]);
  let amounts, amountError;
  try { amounts = quoteAmounts(form); } catch (failure) { amountError = failure.message; }
  const currentPricing = taxMode === "no_tax"
    ? amounts && { ...amounts, tax_snapshot: { mode: "no_tax", countryCode, currencyCode } }
    : pricing?.key === pricingKey ? pricing.result : null;
  const shipping = Number(form.shipping) || 0;
  const flatDisc = Number(form.flatDiscount) || 0;
  const calculate = async () => {
    setBusy(true);
    setPricing(null);
    setError("");
    try {
      const stamp = new Date();
      const issueDate = new Date(stamp.valueOf() - stamp.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const { items, discount_minor, shipping_minor } = quoteAmounts(form);
      const { data, error: failure } = await supabase.functions.invoke("workspace-quotation-tax", { body: {
        action: "calculate", workspace_id: workspaceId, currency_code: currencyCode, issue_date: issueDate,
        items, discount_minor, shipping_minor,
        tax_jurisdiction_id: regional ? destination.trim().toUpperCase() : undefined,
        tax_code: isIndia ? "GST_" + form.taxRate : undefined,
        india_supply_type: isIndia ? supply : undefined,
        tax_city: countryCode === "US" ? taxCity.trim() : undefined,
        tax_county: countryCode === "US" ? taxCounty.trim() : undefined,
        tax_postal_code: taxPostalCode.trim() || undefined,
        collection_obligation_attested: ["US", "CA"].includes(countryCode) ? collectionAttested : undefined,
        nexus_confirmed: countryCode === "US" ? nexusConfirmed : undefined,
        product_taxability_confirmed: countryCode === "US" ? productTaxabilityConfirmed : undefined,
        tax_category_id: undefined,
      } });
      if (failure) {
        const details = await failure.context?.clone?.()?.json().catch(() => null);
        throw new Error(details?.error || failure.message);
      }
      if (!["verified", "baseline_estimate"].includes(data?.status)) throw new Error("A published tax rule or supported API baseline is required to save this estimate.");
      setPricing({ key: pricingKey, result: { ...data, issueDate } });
    } catch (failure) {
      setError(failure.message || "Could not calculate quotation tax.");
    } finally {
      setBusy(false);
    }
  };
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving || busy) return;
    if (!workspaceId || !countryCode || !currencyCode) return setError("Reload the workspace before saving.");
    if (!form.clientName.trim()) return setError("Enter a client name.");
    if (!currentPricing || amountError) return setError(amountError || "Calculate the estimate before saving.");
    const quotation = {
      id: genId("quo"), number: `QTN-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, clientName: form.clientName,
      clientEmail: form.clientEmail, date: currentPricing?.issueDate || new Date().toISOString().slice(0, 10),
      total: currentPricing.total_minor / 100, currency: currencyCode,
      countryCode, status: "draft", taxRate: currentPricing.tax_rate_bps / 100,
      taxEstimate: {
        rule: currentPricing.tax_snapshot, subtotalMinor: currentPricing.subtotal_minor,
        discountMinor: currentPricing.discount_minor, shippingMinor: currentPricing.shipping_minor,
        taxMinor: currentPricing.tax_minor, totalMinor: currentPricing.total_minor,
      },
      taxContext: taxMode === "published" ? {
        countryCode, mode:"automatic", taxMode:"taxable", priceMode:"exclusive",
        taxTreatment:"standard", taxCategory:"standard-rated",
        taxCode:isIndia ? "GST_" + form.taxRate : null,
        indiaSupplyType:isIndia ? supply : null,
        destinationJurisdiction:countryCode === "US"
          ? { state:destination.trim().split("-").pop().toUpperCase(), city:taxCity.trim(), county:taxCounty.trim(), postalCode:taxPostalCode.trim() }
          : countryCode === "CA" ? { province:destination.trim().split("-").pop().toUpperCase(), postalCode:taxPostalCode.trim() } : {},
        collectionObligationAttested:collectionAttested,
        nexusConfirmed, productTaxabilityConfirmed,
        placeOfSupply:regional ? destination.trim() : "",
        placeOfSupplyConfirmed:false, taxCategoryConfirmed:false,
        registrationConfirmed:false, taxDetailsConfirmed:false,
      } : { countryCode, taxMode: "no_tax", noTaxConfirmed: false },
      items: form.items, shipping, flatDiscount: flatDisc, pctDiscount: Number(form.pctDiscount) || 0,
      terms: form.terms, bank: form.bank, notes: form.notes, attachmentName: form.attachmentName, signature: form.signature,
      design: selectedDesign, business: loadState(KEYS.businessProfile, {}) || {},
    };
    setSaving(true);
    setError("");
    try { await onSave(quotation); }
    catch { setError("Could not confirm the save. Check your quotations before retrying. Your entries are still here."); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={saving ? undefined : onClose}>
      <div className="max-h-[92vh] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold text-slate-900">New quotation</h3><button onClick={saving ? undefined : onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>

        <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-[#1749D8]">Basic details</p>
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
            <div key={it.id} className="mb-3 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5">
              <label className="mb-2 block text-[10px] font-semibold text-slate-500">Use saved product or service
                <select aria-label={`Catalogue item for quotation line ${it.id}`} className={inputCls + " mt-1 bg-white"} value={it.catalogType && it.catalogRef ? `${it.catalogType}:${it.catalogRef}` : ""} onChange={(event) => selectCatalogItem(it.id, event.target.value)}>
                  <option value="">Choose from catalogue (optional)</option>
                  {catalogProducts.length > 0 && <optgroup label="Products">{catalogProducts.map((item) => <option key={item.id} value={`stock:${item.id}`}>{item.name}{item.variantLabel ? ` · ${item.variantLabel}` : ""} · {money2(item.price || 0, currencyCode)}</option>)}</optgroup>}
                  {catalogServices.length > 0 && <optgroup label="Services">{catalogServices.map((item) => <option key={item.id} value={`service:${item.id}`}>{item.name} · {money2(item.rate || 0, currencyCode)}</option>)}</optgroup>}
                </select>
              </label>
              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_64px_96px_32px]">
                <input aria-label="Quotation line description" className={inputCls + " mt-0 bg-white"} value={it.description} onChange={(e) => setItem(it.id, "description", e.target.value)} placeholder="Description" />
                <input aria-label="Quotation line quantity" type="number" min="0.0001" step="any" className={inputCls + " mt-0 bg-white"} value={it.quantity} onChange={(e) => setItem(it.id, "quantity", Number(e.target.value))} />
                <input aria-label="Quotation line rate" type="number" min="0" step="0.01" className={inputCls + " mt-0 bg-white"} value={it.rate} onChange={(e) => setItem(it.id, "rate", e.target.value)} placeholder="Rate" />
                <button type="button" aria-label="Remove quotation line" onClick={() => removeItem(it.id)} className="min-h-10 rounded-md p-1.5 text-red-500 hover:bg-red-50"><X className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
          <button onClick={addItem} className="text-[11px] font-bold text-[#1749D8] hover:underline">+ Add line</button>
        </div>

        <div className="mt-3 grid gap-2 rounded-xl border border-slate-200 p-3">
          {isIndia && taxMode === "published" && <label className="text-xs font-semibold text-slate-600">GST rate<select className={inputCls} value={form.taxRate} onChange={(e) => set("taxRate", e.target.value)}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select></label>}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Quotation type</legend>
            <div className="grid grid-cols-2 gap-2">
              {[["no_tax", "Commercial · No tax"], ["published", taxName + " estimate"]].map(([mode, label]) =>
                <button key={mode} type="button" aria-pressed={taxMode === mode} disabled={busy}
                  className={`min-h-12 rounded-lg border p-2 text-sm font-semibold ${taxMode === mode ? "border-blue-700 bg-blue-50 text-blue-800" : "bg-white text-slate-700"}`}
                  onClick={() => { setTaxMode(mode); setPricing(null); setError(""); }}>{label}</button>)}
            </div>
          </fieldset>
          {taxMode === "published" && <>
            {regional && <label className="text-xs font-semibold text-slate-600">Customer destination<input className={inputCls} value={destination} onChange={e => setDestination(e.target.value)} placeholder={countryCode === "US" ? "e.g. US-CA" : "e.g. CA-QC"} maxLength={32} /></label>}
            {countryCode === "CA" && <label className="text-xs font-semibold">Postal code<input className={inputCls} value={taxPostalCode} onChange={e => setTaxPostalCode(e.target.value)} maxLength={10} /></label>}
            {countryCode === "US" && <>
              <label className="text-xs font-semibold text-slate-600">Customer city<input className={inputCls} value={taxCity} onChange={e => setTaxCity(e.target.value)} placeholder="City" maxLength={100} /></label>
              <label className="text-xs font-semibold text-slate-600">Customer county<input className={inputCls} value={taxCounty} onChange={e => setTaxCounty(e.target.value)} placeholder="County" maxLength={100} /></label>
              <label className="text-xs font-semibold text-slate-600">Postal code<input className={inputCls} value={taxPostalCode} onChange={e => setTaxPostalCode(e.target.value)} placeholder="ZIP / postal code" maxLength={20} /></label>
              <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={nexusConfirmed} onChange={e => setNexusConfirmed(e.target.checked)} /> Seller nexus confirmed</label>
              <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={productTaxabilityConfirmed} onChange={e => setProductTaxabilityConfirmed(e.target.checked)} /> Product taxability confirmed</label>
              <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={collectionAttested} onChange={e => setCollectionAttested(e.target.checked)} /> Collection obligation confirmed</label>
            </>}
            {countryCode === "CA" && <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={collectionAttested} onChange={e => setCollectionAttested(e.target.checked)} /> GST/HST collection obligation confirmed</label>}
            {isIndia && <label className="text-xs font-semibold text-slate-600">Place of supply<select className={inputCls} value={supply} onChange={e => setSupply(e.target.value)}><option value="">Choose supply type</option><option value="INTRA">Same state (CGST + SGST)</option><option value="INTER">Interstate (IGST)</option></select></label>}
            <p className="text-xs text-slate-600">Confirm the applicable tax and destination before invoicing.{countryCode === "US" && " Local sales tax may apply."}</p>
            <button type="button" className={btnGhost} disabled={busy || !workspaceId || (regional && !destination.trim()) || (isIndia && !supply) || (countryCode === "US" && (!taxCity.trim() || !taxCounty.trim() || !taxPostalCode.trim() || !nexusConfirmed || !productTaxabilityConfirmed || !collectionAttested)) || (countryCode === "CA" && !collectionAttested)} onClick={calculate}>{busy ? "Calculating…" : "Calculate tax estimate"}</button>
          </>}
          {currentPricing?.components?.length > 0 && <div className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600"><p className="font-semibold">Tax components</p>{currentPricing.components.map((component) => <div key={component.id} className="flex justify-between gap-2"><span>{countryCode === "GB" ? "VAT" : component.name} ({(component.rateBps / 100).toFixed(2)}%)</span><span>{money2((currentPricing.taxable_minor * component.rateBps / 10000) / 100, currencyCode)}</span></div>)}</div>}
          {currentPricing?.tax_snapshot?.disclosure && <p className="text-xs text-amber-700">{currentPricing.tax_snapshot.disclosure}</p>}
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </div>

        <button onClick={() => setAdv((v) => !v)} className="mt-4 flex w-full items-center justify-between rounded-xl border border-[#E5E7EB] bg-slate-50 px-3 py-2.5 text-[12px] font-bold text-slate-700 hover:bg-slate-100">
          <span>Advanced details {adv ? "" : "(shipping, discounts, terms, bank, signature)"}</span>
          <ChevronDown className={`h-4 w-4 transition-transform ${adv ? "rotate-180" : ""}`} />
        </button>
        {adv && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E5E7EB] p-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-slate-500">Shipping / handling ({currencyCode})<input type="number" className={inputCls} value={form.shipping} onChange={(e) => set("shipping", e.target.value)} placeholder="0" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Flat discount ({currencyCode})<input type="number" className={inputCls} value={form.flatDiscount} onChange={(e) => set("flatDiscount", e.target.value)} placeholder="0" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Percentage discount (%)<input type="number" className={inputCls} value={form.pctDiscount} onChange={(e) => set("pctDiscount", e.target.value)} placeholder="0" /></label>
            <label className="block text-[12px] font-semibold text-slate-500">Payment instructions<input className={inputCls} value={form.bank} onChange={(e) => set("bank", e.target.value)} placeholder="Enter verified bank or UPI details (optional)" maxLength={240} /><span className="mt-1 block text-[10px] font-normal text-slate-400">Use only payment details verified for your business. No sample account is prefilled.</span></label>
            <label className="block text-[12px] font-semibold text-slate-500 sm:col-span-2">Terms & conditions<textarea className={`${inputCls} min-h-[72px]`} value={form.terms} onChange={(e) => set("terms", e.target.value)} /></label>
            <label className="block text-[12px] font-semibold text-slate-500 sm:col-span-2">Notes<textarea className={`${inputCls} min-h-[56px]`} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional note for the client" /></label>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#E5E7EB] px-3 py-2 text-[11px] font-semibold text-slate-500 hover:border-[#1749D8] hover:text-[#1749D8]"><Paperclip className="h-3.5 w-3.5" />{form.attachmentName || "Add attachment"}<input type="file" className="hidden" onChange={onAttach} /></label>
            <label className="flex items-center gap-2 rounded-lg border border-dashed border-[#E5E7EB] px-3 py-2 text-[11px] font-semibold text-slate-500"><PenLine className="h-3.5 w-3.5" />Signature<input className="flex-1 bg-transparent text-[11px] font-medium text-slate-700" value={form.signature} onChange={(e) => set("signature", e.target.value)} placeholder="Type signature" /></label>
          </div>
        )}

        <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-[12px]">
          <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{money2((amounts?.subtotal_minor || 0) / 100, currencyCode)}</span></div>
          {(amounts?.discount_minor > 0) && <div className="flex justify-between text-slate-500"><span>Discount</span><span>-{money2(amounts.discount_minor / 100, currencyCode)}</span></div>}
          <div className="flex justify-between text-slate-500"><span>{taxMode === "published" ? taxName + " estimate" : "No tax charged"}</span><span>{!currentPricing ? "—" : money2(currentPricing.tax_minor / 100, currencyCode)}</span></div>
          {shipping > 0 && <div className="flex justify-between text-slate-500"><span>Shipping</span><span>{money2(shipping, currencyCode)}</span></div>}
          <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold"><span className="text-slate-700">Total</span><span className="text-[#6D28D9]">{!currentPricing ? "—" : money2(currentPricing.total_minor / 100, currencyCode)}</span></div>
        </div>
        <div className="mt-4 flex justify-end gap-2"><button onClick={saving ? undefined : onClose} className={btnGhost}>Cancel</button><button onClick={save} disabled={saving || busy || (taxMode === "published" && !currentPricing)} className={btnAccent}>{saving ? "Saving…" : "Save quotation"}</button></div>
      </div>
    </div>
  );
}
