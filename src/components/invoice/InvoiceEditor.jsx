import TaxLookup from "@/components/workspace/TaxLookup";
import { useState } from "react";
import PlanFeatureIcon from "@/components/PlanFeatureIcon";
import { findDuplicateClient, searchWorkspaceClients, toInvoiceClient } from "@/global/crm/client-directory.js";
import { KEYS, loadList, saveList, genId } from "@/lib/stores";
import { SUPPORTED_CURRENCIES } from "@/lib/currency";
import { getCountryByCode } from "@/global/countries/country-registry.js";
import { getCountryExperience } from "@/global/countries/country-experience.js";
import HSNAutocomplete from "@/components/HSNAutocomplete";
import DesignPicker from "@/components/invoice/DesignPicker";
import GlobalTaxEditor from "@/components/invoice/GlobalTaxEditor";
import { AlertCircle, BadgeCheck, BriefcaseBusiness, CalendarDays, Copy, FileText, ImagePlus, LockKeyhole, Pencil, Plus, Scissors, Send, Sparkles, Trash2, WalletCards } from "lucide-react";

const inputClass = "plivex-form-field mt-1.5 min-h-10 w-full rounded-xl border border-border bg-card px-3 py-2.5 text-[13px] leading-5 text-foreground shadow-[0_1px_2px_rgba(15,23,42,.025)] transition-[border-color,box-shadow] placeholder:text-muted-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/10";
const smallInputClass = "plivex-form-field min-h-9 w-full rounded-lg border border-border bg-card px-2.5 py-2 text-[13px] text-foreground focus:border-primary focus:ring-2 focus:ring-primary/10";
const descInputClass = "plivex-form-field min-h-11 w-full min-w-0 rounded-xl border border-border bg-card px-3.5 py-3 text-[14px] text-foreground transition-colors placeholder:text-muted-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/10";
const itemDescInputClass = "block w-full min-w-0 max-w-full rounded-lg border bg-card px-3 text-[14px] text-foreground transition-colors placeholder:text-muted-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/10 sm:px-3.5";
const dateInputClass = "plivex-form-field mt-1.5 block h-11 w-full min-w-0 cursor-pointer rounded-xl border border-border bg-card px-3 text-[14px] font-medium text-foreground transition-colors focus:border-primary focus:ring-2 focus:ring-primary/10 sm:min-w-[150px]";
const invalidInputClass = "border-destructive focus:border-destructive focus:ring-destructive/10";
const withErrorClass = (baseClass, error) => `${baseClass} ${error ? invalidInputClass : ""}`;

function Field({ label, children, hint, error }) {
  return (
    <label className="block min-w-0 text-[12px] font-semibold leading-5 text-slate-600">
      <span className="flex items-center justify-between">{label}{hint && <span className="font-normal opacity-70">{hint}</span>}</span>
      {children}
      {error && <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-destructive"><AlertCircle className="h-3 w-3" />{error}</span>}
    </label>
  );
}

function openPicker(event) {
  // Open the native calendar straight away on tap/click (no need to aim at the tiny icon).
  try { if (typeof event.currentTarget.showPicker === "function") event.currentTarget.showPicker(); } catch { /* some browsers need a user gesture; typing still works */ }
}

function SectionCard({ icon: Icon, title, eyebrow, children, action }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(24,24,40,.03)] transition-colors sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-100 to-blue-100 text-primary ring-1 ring-blue-200/60"><Icon className="h-4 w-4" /></div>
          <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary/70">{eyebrow || "Invoice details"}</p><h2 className="mt-0.5 text-[15px] font-bold tracking-[-0.025em] text-foreground">{title}</h2></div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function InvoiceEditor({ invoice: preview, editable = preview, setInvoice, user, workspaceTaxProfile, globalTaxCalculation, errors, onClearError, onToast, onSignature, canAccess = () => true, onLocked = () => {}, design }) {
  // Keep original GST values editable when switching back from commercial mode.
  const invoice = { ...preview, business: editable.business, items: editable.items, taxRate: editable.taxRate };
  const stockItems = loadList(KEYS.stock);
  const serviceItems = loadList(KEYS.services);
  const variantParentIds = new Set(stockItems.filter((item) => item.variantOf).map((item) => item.variantOf));
  const skuByProductName = new Map();
  const ambiguousProductNames = new Set();
  stockItems.forEach((item) => {
    const name = String(item.name || "").trim().toLowerCase();
    if (!name) return;
    const sku = String(item.sku || "").trim().toLowerCase();
    if (skuByProductName.has(name) && skuByProductName.get(name) !== sku) ambiguousProductNames.add(name);
    else skuByProductName.set(name, sku);
  });
  const invoiceSelectableStock = stockItems.filter((item) => {
    const name = String(item.name || "").trim().toLowerCase();
    return !item.variantOf && !variantParentIds.has(item.id) && !ambiguousProductNames.has(name);
  });
  const [savedClients, setSavedClients] = useState(() => loadList(KEYS.clients));
  const [clientSearchOpen, setClientSearchOpen] = useState(false);
  const matchingClients = searchWorkspaceClients(savedClients, invoice.client.name, 6);
  const chooseClient = (client) => {
    setInvoice((old) => ({ ...old, client: { ...old.client, ...toInvoiceClient(client) } }));
    onClearError("clientName");
    setClientSearchOpen(false);
    onToast("Client details filled from your saved directory");
  };
  const addClientToDirectory = () => {
    if (!invoice.client.name.trim()) return;
    const email = String(invoice.client.email || "").trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      onToast("Enter a valid client email address before adding this client.");
      return;
    }
    const candidate = toInvoiceClient({ ...invoice.client, email });
    const duplicate = findDuplicateClient(savedClients, candidate);
    if (duplicate) { chooseClient(duplicate); onToast("Existing client selected; no duplicate was created"); return; }
    const next = [{ ...candidate, id: genId("client") }, ...savedClients];
    setSavedClients(next);
    saveList(KEYS.clients, next);
    onToast("Client added to your saved directory");
  };
  const activeWorkspaceCountry = workspaceTaxProfile?.countryCode || user?.country_code || "";
  const commercial = invoice.globalTax?.taxMode === "no_tax";
  const isGlobalWorkspace = Boolean(activeWorkspaceCountry && activeWorkspaceCountry !== "IN");
  const baseCurrencyCode = workspaceTaxProfile?.currencyCode || user?.currency_code || invoice.currency || "";
  const countryExperience = getCountryExperience(activeWorkspaceCountry);
  const canUseMultiCurrency = activeWorkspaceCountry === "IN" && canAccess("multi_currency");
  const setBusiness = (key, value) => { setInvoice((old) => ({ ...old, business: { ...old.business, [key]: value } })); if (key === "name") onClearError("businessName"); };
  const setClient = (key, value) => { setInvoice((old) => ({ ...old, client: { ...old.client, [key]: value } })); if (key === "name") onClearError("clientName"); };
  const updateItem = (id, key, value) => {
    setInvoice((old) => ({ ...old, items: old.items.map((item) => item.id === id ? { ...item, [key]: key === "quantity" || key === "rate" ? (value === "" ? "" : Number(value)) : value } : item) }));
    if (key === "description") onClearError(`item.${id}.description`);
    if (key === "rate") onClearError(`item.${id}.rate`);
  };
  const selectCatalogItem = (lineId, selection) => {
    const [type, recordId] = String(selection || "").split(":");
    const record = type === "stock" ? invoiceSelectableStock.find((item) => item.id === recordId) : type === "service" ? serviceItems.find((item) => item.id === recordId) : null;
    if (!record) return;
    const rate = type === "stock" ? record.price : record.rate;
    setInvoice((old) => ({ ...old, items: old.items.map((item) => item.id === lineId
      ? { ...item, description: record.name, rate: Number(rate ?? 0) }
      : item) }));
    onClearError(`item.${lineId}.description`);
    onClearError(`item.${lineId}.rate`);
    onToast(`${type === "stock" ? "Product" : "Service"} added from your saved catalogue`);
  };
  const addItem = () => { const id = `item-${Date.now()}`; setInvoice((old) => ({ ...old, items: [...old.items, { id, description: "", quantity: "", rate: "", gstRate: old.taxRate, unitCode: "OTH" }] })); onToast("Line item added"); };
  const duplicateItem = (item) => { const id = `item-${Date.now()}`; setInvoice((old) => ({ ...old, items: [...old.items, { ...item, id, description: `${item.description} (copy)` }] })); onToast("Line item duplicated"); };
  const deleteItem = (id) => { if (invoice.items.length === 1) { onToast("Keep at least one line item", "info"); return; } setInvoice((old) => ({ ...old, items: old.items.filter((item) => item.id !== id) })); onToast("Line item removed", "info"); };
  const uploadImage = (event, key) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { setInvoice((old) => ({ ...old, [key]: String(reader.result) })); onToast(`${key === "logo" ? "Logo" : "Signature"} added`); }; reader.readAsDataURL(file); };
  return (
    <div className="space-y-4">
      <SectionCard icon={Sparkles} eyebrow="Look & feel" title="Invoice design" action={<span className="font-mono-ui text-[10px] text-muted-foreground">2 free · 3 pro</span>}>
        <DesignPicker value={design} onChange={(id) => setInvoice((old) => ({ ...old, design: id }))} canPremium={canAccess("premium_designs")} onLocked={onLocked} />
      </SectionCard>
      <SectionCard icon={BriefcaseBusiness} eyebrow="From" title="Your business" action={<span className="flex items-center gap-1 text-[10px] text-emerald-600"><BadgeCheck className="h-3 w-3" />Ready to send</span>}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Your Business Name" error={errors.businessName}><input required data-testid="input-business-name" className={withErrorClass(inputClass, errors.businessName)} value={invoice.business.name} onChange={(e) => setBusiness("name", e.target.value)} placeholder="Your Business Name (required)" /></Field><Field label={isGlobalWorkspace ? (countryExperience?.business.registrationLabel || "Tax registration number") : "GSTIN"} hint="Optional"><input data-testid="input-gstin" className={inputClass} value={invoice.business.gstin} onChange={(e) => setBusiness("gstin", e.target.value)} placeholder={isGlobalWorkspace ? `Enter ${countryExperience?.business.registrationLabel || "local tax registration number"}` : "22AAAAA0000A1Z5"} /></Field><Field label="Email"><input data-testid="input-business-email" type="email" className={inputClass} value={invoice.business.email} onChange={(e) => setBusiness("email", e.target.value)} placeholder="you@studio.in" /></Field><Field label="Phone"><input data-testid="input-business-phone" className={inputClass} value={invoice.business.phone} onChange={(e) => setBusiness("phone", e.target.value)} placeholder={getCountryByCode(activeWorkspaceCountry)?.phoneCode || ""} /></Field></div>
        <Field label="Business address"><textarea data-testid="input-business-address" className={`${inputClass} min-h-[68px]`} value={invoice.business.address} onChange={(e) => setBusiness("address", e.target.value)} placeholder="Enter address (optional)" /></Field>
        <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t pt-4">{canAccess("custom_logo") ? (<label className="relative flex cursor-pointer items-center gap-2 rounded-lg border border-dashed py-2 ps-3 pe-12 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"><ImagePlus className="h-3.5 w-3.5" />{invoice.logo ? "Replace logo" : "Add logo"}<PlanFeatureIcon feature="custom_logo" /><input data-testid="input-logo-upload" type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => uploadImage(e, "logo")} /></label>) : (<button type="button" onClick={onLocked} className="relative flex cursor-pointer items-center gap-2 rounded-lg border border-dashed py-2 ps-3 pe-12 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"><LockKeyhole className="h-3.5 w-3.5" />{invoice.logo ? "Replace logo" : "Add logo"}<PlanFeatureIcon feature="custom_logo" /></button>)}<button data-testid="button-draw-signature" onClick={onSignature} className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"><Pencil className="h-3.5 w-3.5" />{invoice.signature ? "Edit signature" : "Draw signature"}</button><label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"><ImagePlus className="h-3.5 w-3.5" />Upload signature<input data-testid="input-signature-upload" type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => uploadImage(e, "signature")} /></label><span className="text-[10px] text-muted-foreground">Optional · shown on the final page</span></div>
      </SectionCard>
      <SectionCard icon={WalletCards} eyebrow="Bill to" title="Client details">
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Contact / Client Name" error={errors.clientName}><div className="relative"><input required data-testid="input-client-name" role="combobox" aria-autocomplete="list" aria-expanded={clientSearchOpen && matchingClients.length > 0} aria-controls="invoice-client-suggestions" className={withErrorClass(inputClass, errors.clientName)} value={invoice.client.name} onFocus={() => setClientSearchOpen(true)} onChange={(e) => { setClient("name", e.target.value); setClientSearchOpen(true); }} onBlur={() => window.setTimeout(() => setClientSearchOpen(false), 120)} placeholder="Contact or client name (required)" />{clientSearchOpen && matchingClients.length > 0 && <div id="invoice-client-suggestions" role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-xl">{matchingClients.map((client) => <button key={client.id} type="button" role="option" aria-selected="false" onMouseDown={(event) => event.preventDefault()} onClick={() => chooseClient(client)} className="flex w-full flex-col items-start rounded-lg px-3 py-2 text-left hover:bg-muted"><span className="text-[13px] font-semibold text-foreground">{client.name}</span><span className="text-[11px] text-muted-foreground">{[client.company, client.email, client.phone].filter(Boolean).join(" · ")}</span></button>)}</div>}</div></Field><Field label="Company Name" hint="Optional"><input data-testid="input-client-company" className={inputClass} value={invoice.client.company} onChange={(e) => setClient("company", e.target.value)} placeholder="Company name (optional)" /></Field><Field label="Email"><input data-testid="input-client-email" type="email" className={inputClass} value={invoice.client.email} onChange={(e) => setClient("email", e.target.value)} placeholder="accounts@client.com" /></Field><Field label="Phone"><input data-testid="input-client-phone" className={inputClass} value={invoice.client.phone} onChange={(e) => setClient("phone", e.target.value)} placeholder={getCountryByCode(activeWorkspaceCountry)?.phoneCode || ""} /></Field><Field label={isGlobalWorkspace ? "Client " + (countryExperience?.business.registrationLabel || "tax registration number") : "GSTIN"} hint="Optional"><input data-testid="input-client-gstin" className={inputClass} value={invoice.client.gstin} onChange={(e) => setClient("gstin", e.target.value)} placeholder={isGlobalWorkspace ? "Enter " + (countryExperience?.business.registrationLabel || "local tax number") + " (optional)" : "22AAAAA0000A1Z5"} /></Field></div><Field label="Client address"><textarea data-testid="input-client-address" className={`${inputClass} min-h-[68px]`} value={invoice.client.address} onChange={(e) => setClient("address", e.target.value)} placeholder="Enter address (optional)" /></Field>
        {invoice.client.name.trim() && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border px-3 py-2"><span className="text-[11px] text-muted-foreground">{findDuplicateClient(savedClients, invoice.client) ? "A matching client is already saved. Select it from the suggestions to fill the saved details." : "Save these contact details to reuse them from CRM and future invoices."}</span>{!findDuplicateClient(savedClients, invoice.client) && <button type="button" onClick={addClientToDirectory} className="min-h-8 rounded-lg border border-primary/30 px-3 text-[11px] font-semibold text-primary hover:bg-primary/5">Add to Clients</button>}</div>}
      </SectionCard>
      <SectionCard icon={CalendarDays} eyebrow="Control the details" title="Invoice settings">
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Invoice no."><input data-testid="input-invoice-number" className={inputClass} value={invoice.number} onChange={(e) => setInvoice((old) => ({ ...old, number: e.target.value }))} placeholder="INV-0001 (optional)" /></Field>{!canUseMultiCurrency ? <Field label={`Workspace base currency · ${baseCurrencyCode || invoice.currency}`}><div data-testid="workspace-base-currency" className={`${inputClass} flex min-h-10 items-center justify-between gap-2 bg-muted/40`}><span className="font-semibold">{baseCurrencyCode || invoice.currency}</span><span className="text-[10px] text-muted-foreground">Included on every plan</span></div><p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">Invoices always use your Workspace's verified base currency. Additional currencies are a separate feature.</p>{!isGlobalWorkspace && <button type="button" onClick={onLocked} className="relative mt-1 flex min-h-7 items-center gap-1 pe-11 text-[10px] font-semibold text-primary hover:underline"><LockKeyhole className="h-3 w-3" />Unlock additional currencies<PlanFeatureIcon feature="multi_currency" /></button>}</Field> : <Field label="Currency"><div className="relative"><PlanFeatureIcon feature="multi_currency" className="end-7 top-3" /><select data-testid="select-currency" className={inputClass} value={invoice.currency} onChange={(e) => setInvoice((old) => ({ ...old, currency: e.target.value }))}>{SUPPORTED_CURRENCIES.map((currency) => <option key={currency.code} value={currency.code}>{currency.label}</option>)}</select></div></Field>}<Field label="Issue date" error={errors.issueDate}><input data-testid="input-issue-date" type="date" onClick={openPicker} className={withErrorClass(dateInputClass, errors.issueDate)} value={invoice.issueDate} onChange={(e) => { setInvoice((old) => ({ ...old, issueDate: e.target.value })); if (e.target.value) onClearError("issueDate"); }} /></Field><Field label="Due date"><input data-testid="input-due-date" type="date" min={invoice.issueDate || undefined} onClick={openPicker} className={dateInputClass} value={invoice.dueDate} onChange={(e) => setInvoice((old) => ({ ...old, dueDate: e.target.value }))} /></Field></div>
        {!isGlobalWorkspace && <div className="mt-3"><Field label="Your UPI ID / VPA" hint="Optional · adds a pay QR"><input data-testid="input-upi-id" className={inputClass} value={invoice.upiId || ""} onChange={(e) => setInvoice((old) => ({ ...old, upiId: e.target.value }))} placeholder="9876543210@paytm" /></Field><label className="mt-2 flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={invoice.shareUpiPayment === true} onChange={(e) => setInvoice((old) => ({ ...old, shareUpiPayment: e.target.checked }))} /><span>Show UPI pay link and QR on the customer invoice-share page</span></label></div>}
      </SectionCard>
      <SectionCard icon={FileText} eyebrow="What you did" title="Line items" action={<span className="font-mono-ui text-[10px] text-muted-foreground">{invoice.items.length.toString().padStart(2, "0")} items</span>}>
        <div className="space-y-3">
          {invoice.items.map((item, index) => (
            <div data-testid={`row-line-item-${item.id}`} key={item.id} className="rounded-lg border bg-background/50 p-3 transition-colors hover:border-primary/30 flex flex-col" style={{ gap: "12px", width: "100%" }}>
              <div className="flex items-start gap-2 w-full">
                <span className="pt-3 font-mono-ui text-[10px] text-muted-foreground shrink-0">{String(index + 1).padStart(2, "0")}</span>
                <div className="min-w-0 flex-1 w-full">
                  <select aria-label={`Choose saved product or service for line ${index + 1}`} className={smallInputClass + " mb-2"} value="" onChange={(event) => selectCatalogItem(item.id, event.target.value)}>
                    <option value="">Choose saved product or service (optional)</option>
                    {invoiceSelectableStock.length > 0 && <optgroup label="Products">{invoiceSelectableStock.map((product) => <option key={product.id} value={`stock:${product.id}`}>{product.name}{product.sku ? ` · ${product.sku}` : ""} · {invoice.currency} {Number(product.price || 0).toFixed(2)}</option>)}</optgroup>}
                    {serviceItems.length > 0 && <optgroup label="Services">{serviceItems.map((service) => <option key={service.id} value={`service:${service.id}`}>{service.name} · {invoice.currency} {Number(service.rate || 0).toFixed(2)}</option>)}</optgroup>}
                  </select>
                  {ambiguousProductNames.size>0&&<p className="mb-2 text-[11px] text-amber-700">Products with the same name but different SKUs are hidden because invoice stock allocation currently matches by product name.</p>}
                  <Field label="" error={errors[`item.${item.id}.description`]}>
                    {isGlobalWorkspace ? <input value={item.description} onChange={(event) => { updateItem(item.id, "description", event.target.value); onClearError(`item.${item.id}.description`); }} placeholder="Product or service description" className={withErrorClass(itemDescInputClass, errors[`item.${item.id}.description`])} /> : <HSNAutocomplete value={item.description} onChange={(v) => { updateItem(item.id, "description", v); onClearError(`item.${item.id}.description`); }} onSelect={(s) => { updateItem(item.id, "description", s.description); updateItem(item.id, "gstRate", s.gst_rate); updateItem(item.id, "hsnSac", s.hsn_code); onToast(`HSN ${s.hsn_code} · ${s.gst_rate}% applied`); }} placeholder="Item name — type to search HSN" className={withErrorClass(itemDescInputClass, errors[`item.${item.id}.description`])} style={{ flex: "1 1 auto", minHeight: "42px", width: "100%" }} />}
                  </Field>
                  {!isGlobalWorkspace && item.hsnSac && <p className="mt-1 text-[10px] text-muted-foreground">HSN/SAC: {item.hsnSac}</p>}
                  {!isGlobalWorkspace && <label className="mt-2 flex items-center gap-1 text-[10px] text-muted-foreground">Unit<select className="rounded-md border border-border bg-background px-2 py-1 text-[10px]" value={item.unitCode || "OTH"} onChange={(e) => updateItem(item.id, "unitCode", e.target.value)}>{["OTH","NOS","KGS","GMS","LTR","MLT","MTR","MTS","PCS","BOX","SET","HRS","DZN"].map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></label>}
                </div>
              </div>
              <div className="flex items-center gap-2 w-full">
                <span className="w-10 shrink-0 text-[10px] font-semibold text-muted-foreground">Qty</span>
                <input data-testid={`input-item-quantity-${item.id}`} type="number" min="0" className={`${smallInputClass} flex-1`} value={item.quantity} onChange={(e) => updateItem(item.id, "quantity", e.target.value)} placeholder="Qty" aria-label="Quantity" />
              </div>
              <div className="flex items-center gap-2 w-full">
                <span className="w-10 shrink-0 text-[10px] font-semibold text-muted-foreground">Rate</span>
                <div className="flex-1">
                  <Field label="" error={errors[`item.${item.id}.rate`]}><div data-testid={`currency-rate-field-${item.id}`} className={withErrorClass("flex min-w-0 w-full items-stretch overflow-hidden rounded-md border bg-background focus-within:border-primary", errors[`item.${item.id}.rate`])}><span className="flex shrink-0 items-center border-r bg-muted/50 px-2.5 text-[10px] font-semibold text-muted-foreground">{invoice.currency || baseCurrencyCode || "Currency"}</span><input required data-testid={`input-item-rate-${item.id}`} type="number" min="0" className={`${smallInputClass} min-w-0 flex-1 border-0 bg-transparent px-2.5 focus-visible:ring-0`} value={item.rate} onChange={(e) => updateItem(item.id, "rate", e.target.value)} placeholder="0.00" aria-label="Rate or amount" /></div></Field>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full">
                {commercial ? <span className="text-xs text-muted-foreground">No tax</span> : isGlobalWorkspace ? (
                  <span className="w-10 shrink-0 text-[10px] font-semibold text-muted-foreground">Tax</span>
                ) : (
                  <>
                    <span className="w-10 shrink-0 text-[10px] font-semibold text-muted-foreground">GST</span>
                    <select data-testid={`select-item-gst-${item.id}`} className={`${smallInputClass} flex-1`} value={item.gstRate ?? invoice.taxRate} onChange={(e) => updateItem(item.id, "gstRate", e.target.value)}><option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18">18%</option><option value="28">28%</option></select>
                  </>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button data-testid={`button-duplicate-item-${item.id}`} onClick={() => duplicateItem(item)} className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-primary" aria-label="Duplicate line item"><Copy className="h-3.5 w-3.5" /></button>
                <button data-testid={`button-delete-item-${item.id}`} onClick={() => deleteItem(item.id)} className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive" aria-label="Delete line item"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
        <button data-testid="button-add-line-item" onClick={addItem} className="mt-4 flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[11px] font-bold text-primary transition-colors hover:bg-secondary"><Plus className="h-3.5 w-3.5" />Add line item</button>
        <datalist id="stock-suggestions">{stockItems.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      </SectionCard>
      <SectionCard icon={Scissors} eyebrow="Tune the total" title="Tax & discount">
        <div id="invoice-tax-choice" className="scroll-mt-24" />
        {activeWorkspaceCountry === "IN" && <div className="mb-3 grid gap-3">
          <Field label="Invoice type">
            <select className={inputClass} value={invoice.globalTax?.taxMode || "taxable"} onChange={e => {
              const taxMode = e.target.value;
              setInvoice(old => ({ ...old, globalTax: { countryCode: "IN", taxMode, noTaxConfirmed: false } }));
            }}>
              <option value="no_tax">Commercial invoice · No GST</option>
              <option value="taxable">Tax invoice · Apply GST</option>
            </select>
          </Field>
          {commercial ? <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-6 shrink-0 accent-primary" checked={invoice.globalTax.noTaxConfirmed === true}
              onChange={e => {
                const noTaxConfirmed = e.target.checked;
                setInvoice(old => ({ ...old, globalTax: { countryCode: "IN", taxMode: "no_tax", noTaxConfirmed } }));
              }} />
            I confirm I am not required to charge GST on this sale.
          </label> : <p className="text-xs text-muted-foreground">Use your saved GSTIN. Check the GST rate on each item and the place of supply.</p>}
        </div>}
        {!commercial && <TaxLookup invoice={invoice} setInvoice={setInvoice} />}
        {isGlobalWorkspace ? (
          <GlobalTaxEditor invoice={invoice} setInvoice={setInvoice} workspaceProfile={workspaceTaxProfile} calculation={globalTaxCalculation} />
        ) : !commercial && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Default GST rate"><div className="relative"><select data-testid="input-tax-rate" className={inputClass} value={invoice.taxRate} onChange={(e) => { const rate = Number(e.target.value); setInvoice((old) => ({ ...old, taxRate: rate, items: old.items.map((item) => ({ ...item, gstRate: rate })) })); }}><option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18">18%</option><option value="28">28%</option></select></div></Field>
            <div className="sm:col-span-2"><Field label="GST breakdown"><div className="flex gap-1 rounded-lg border bg-background p-1"><button type="button" data-testid="button-tax-split" onClick={() => setInvoice((old) => ({ ...old, taxMode: "split" }))} className={`flex-1 rounded-md px-2 py-2 text-[10px] font-bold transition-colors ${invoice.taxMode === "split" ? "bg-secondary text-primary" : "text-muted-foreground"}`}>CGST + SGST</button><button type="button" data-testid="button-tax-igst" onClick={() => setInvoice((old) => ({ ...old, taxMode: "igst" }))} className={`flex-1 rounded-md px-2 py-2 text-[10px] font-bold transition-colors ${invoice.taxMode === "igst" ? "bg-secondary text-primary" : "text-muted-foreground"}`}>IGST</button></div></Field></div>
          </div>
        )}
        <div className="mt-3">
          <Field label="Discount"><div className="grid grid-cols-[minmax(0,1fr)_76px] items-start gap-2"><input data-testid="input-discount" aria-label="Discount amount" type="number" inputMode="decimal" min="0" className={`${inputClass} mt-1.5 w-full min-w-0 px-3 text-[16px] font-semibold tabular-nums`} value={invoice.discount} placeholder="0" onChange={(e) => setInvoice((old) => ({ ...old, discount: e.target.value === "" ? "" : Number(e.target.value) }))} /><select data-testid="select-discount-type" aria-label="Discount type" className={`${inputClass} mt-1.5 w-full min-w-0 px-2 text-[15px] font-semibold`} value={invoice.discountType} onChange={(e) => setInvoice((old) => ({ ...old, discountType: e.target.value }))}><option value="percent">%</option><option value="flat">{invoice.currency || baseCurrencyCode || "Currency"}</option></select></div></Field>
        </div>
      </SectionCard>
      <SectionCard icon={Send} eyebrow="A little context" title="Notes & terms">
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Note to client" hint="Warm and human"><textarea data-testid="input-notes" className={`${inputClass} min-h-[96px] resize-y`} value={invoice.notes} onChange={(e) => setInvoice((old) => ({ ...old, notes: e.target.value }))} /></Field><Field label="Payment terms"><textarea data-testid="input-terms" className={`${inputClass} min-h-[96px] resize-y`} value={invoice.terms} onChange={(e) => setInvoice((old) => ({ ...old, terms: e.target.value }))} /></Field></div>
      </SectionCard>
    </div>
  );
}

export { InvoiceEditor };
