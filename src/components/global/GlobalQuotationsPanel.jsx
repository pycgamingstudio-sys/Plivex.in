import { copyQuotationShareLink } from "@/lib/invoiceShare";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Plus, Download, ArrowRight, CheckCircle2, XCircle, Send } from "lucide-react";
import { jsPDF } from "jspdf";
import { supabase } from "@/api/backendClient";

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const digits = (currency) => {
  try { return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits; }
  catch { return 2; }
};
const minor = (amount, currency) => Math.round(Number(amount || 0) * (10 ** digits(currency)));
const formatMoney = (amount, currency, locale) => new Intl.NumberFormat(locale || "en", {
  style: "currency", currency: currency || "USD",
}).format(Number(amount || 0) / (10 ** digits(currency || "USD")));
const field = "w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";
const statusTone = {
  draft: "bg-slate-100 text-slate-700",
  sent: "bg-blue-50 text-blue-700",
  accepted: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
  expired: "bg-amber-50 text-amber-800",
  converted: "bg-emerald-50 text-emerald-700",
};
const newId = () => crypto.randomUUID();

export default function GlobalQuotationsPanel({ account }) {
  const currency = account?.currency_code || "USD";
  const countryCode = String(account?.country_code || "").toUpperCase();
  const locale = account?.locale_code || "en";
  const [records, setRecords] = useState([]);
  const [clients, setClients] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloadingQuotationId, setDownloadingQuotationId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState({
    client_id: "", issue_date: today(), valid_until: "", notes: "", tax_code: "GST_18", tax_treatment: "standard", tax_category: "standard-rated", india_supply_type: "INTRA", tax_jurisdiction_id: "",
    items: [{ description: "", quantity: "1", unit_price: "", discount: "0" }],
  });

  const request = useCallback(async (payload) => {
    if (!account?.workspace_id) throw new Error("Your Main Workspace is not ready.");
    const { data, error: invokeError } = await supabase.functions.invoke("global-quotations", {
      body: { ...payload, workspace_id: account.workspace_id },
    });
    if (invokeError) {
      let message = invokeError.message || "Quotation request failed.";
      try {
        const response = await invokeError.context?.clone?.json();
        if (typeof response?.error === "string") message = response.error;
      } catch { /* keep SDK message */ }
      throw new Error(message);
    }
    if (!data?.ok) throw new Error(data?.error || "Quotation request failed.");
    return data;
  }, [account?.workspace_id]);

  const refresh = useCallback(async () => {
    const [quotationData, clientData] = await Promise.all([
      request({ action: "list" }),
      supabase.functions.invoke("global-business-records", {
        body: { workspace_id: account.workspace_id, table: "clients", action: "list", limit: 100 },
      }),
    ]);
    if (clientData.error) throw new Error(clientData.error.message || "Could not load customers.");
    setRecords(Array.isArray(quotationData.records) ? quotationData.records : []);
    setClients(clientData.data?.records || []);
  }, [account.workspace_id, request]);

  useEffect(() => { refresh().catch((loadError) => setError(loadError.message)); }, [refresh]);

  async function copySecureLink(quotationId) {
    setBusy(true); setError(""); setNotice("");
    try {
      await copyQuotationShareLink({ quotationId });
      setNotice("Secure quotation link copied.");
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  const selected = records.find((entry) => entry.quotation.id === selectedId) || null;
  const clientName = (entry) => entry?.client?.name?.trim()
    || clients.find((client) => client.id === entry?.quotation?.client_id)?.name?.trim()
    || entry?.quotation?.client_name?.trim()
    || "No customer";
  const totals = useMemo(() => records.reduce((sum, entry) => ({
    all: sum.all + 1,
    open: sum.open + (["draft", "sent"].includes(entry.quotation.status) ? 1 : 0),
    accepted: sum.accepted + (entry.quotation.status === "accepted" ? 1 : 0),
    converted: sum.converted + (entry.quotation.status === "converted" ? 1 : 0),
  }), { all: 0, open: 0, accepted: 0, converted: 0 }), [records]);

  const updateItem = (index, key, value) => setForm((current) => ({
    ...current,
    items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item),
  }));
  const addItem = () => setForm((current) => current.items.length >= 100 ? current : ({
    ...current, items: [...current.items, { description: "", quantity: "1", unit_price: "", discount: "0" }],
  }));

  const createQuotation = async (event) => {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      if (form.valid_until && form.valid_until < form.issue_date) throw new Error("Validity date cannot be before the quotation date.");
      const items = form.items.map((item) => ({
        description: item.description.trim(),
        quantity: Number(item.quantity),
        unit_price_minor: minor(item.unit_price, currency),
        discount_minor: minor(item.discount, currency),
      }));
      if (items.some((item) => !item.description || !Number.isFinite(item.quantity) || item.quantity <= 0)) {
        throw new Error("Add a description and valid quantity for every line.");
      }
      const data = await request({
        action: "create", client_id: form.client_id || null, currency_code: currency,
        issue_date: form.issue_date, valid_until: form.valid_until || null,
        notes: form.notes.trim() || null, items, idempotency_key: newId(),
        tax_code: countryCode === "IN" ? form.tax_code : null,
        tax_treatment: form.tax_treatment || "standard",
        tax_category: form.tax_category || "standard-rated",
        india_supply_type: countryCode === "IN" ? form.india_supply_type : null,
        tax_jurisdiction_id: ["US","CA"].includes(countryCode) ? form.tax_jurisdiction_id : null,
      });
      setShowCreate(false);
      setSelectedId(data.quotation?.id || "");
      setForm({ client_id: "", issue_date: today(), valid_until: "", notes: "", tax_code: "GST_18", tax_treatment: "standard", tax_category: "standard-rated", india_supply_type: "INTRA", tax_jurisdiction_id: "", items: [{ description: "", quantity: "1", unit_price: "", discount: "0" }] });
      setNotice("Quotation saved as a draft. It is not an invoice and cannot collect payments.");
      await refresh();
    } catch (saveError) { setError(saveError.message || "Could not create quotation."); }
    finally { setBusy(false); }
  };

  const changeStatus = async (status) => {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await request({ action: "status", quotation_id: selected.quotation.id, status });
      setNotice(status === "sent" ? "Quotation marked as sent. Share the PDF with your customer yourself." : `Quotation marked as ${status}.`);
      await refresh();
    } catch (statusError) { setError(statusError.message || "Could not update quotation."); }
    finally { setBusy(false); }
  };

  const convertToInvoice = async () => {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request({ action: "convert", quotation_id: selected.quotation.id });
      setNotice(`Converted to invoice draft ${result.invoice?.invoice_number || ""}. Review and issue it from Sales → Invoices.`);
      await refresh();
    } catch (convertError) { setError(convertError.message || "Could not convert quotation."); }
    finally { setBusy(false); }
  };

  const downloadPdf = (entry) => {
    const quotationId = entry?.quotation?.id || "";
    setDownloadingQuotationId(quotationId);
    try {
      const { quotation, client, items = [] } = entry;
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      doc.setFontSize(21); doc.setTextColor(91, 33, 182); doc.text("PLIVEX", 16, 20);
      doc.setFontSize(17); doc.setTextColor(20, 20, 20); doc.text("QUOTATION", 16, 32);
      doc.setFontSize(9); doc.setTextColor(90, 90, 90);
      doc.text(`Quotation: ${quotation.quotation_number}`, 16, 42);
      doc.text(`Date: ${quotation.issue_date}`, 16, 48);
      doc.text(`Valid until: ${quotation.valid_until || "Not specified"}`, 16, 54);
      doc.text(`Currency: ${quotation.currency_code}`, 16, 60);
      doc.setFontSize(11); doc.setTextColor(25, 25, 25);
      doc.text("Prepared for", 16, 74);
      doc.setFontSize(10); doc.text(String(client?.name || "Customer"), 16, 81);
      if (client?.email) doc.text(String(client.email), 16, 87);
      if (client?.phone) doc.text(String(client.phone), 16, 93);
      const drawHeader = (y) => {
        doc.setFillColor(246, 244, 251); doc.rect(16, y - 5, pageWidth - 32, 10, "F");
        doc.setFontSize(8); doc.setTextColor(75, 65, 90);
        doc.text("Description", 19, y + 1); doc.text("Qty", 116, y + 1, { align: "right" });
        doc.text("Unit price", 151, y + 1, { align: "right" }); doc.text("Amount", 190, y + 1, { align: "right" });
      };
      let y = 108; drawHeader(y); y += 12;
      doc.setFontSize(9); doc.setTextColor(35, 35, 35);
      for (const line of items) {
        const description = doc.splitTextToSize(String(line.description || ""), 82);
        const rowHeight = Math.max(8, description.length * 4.5);
        if (y + rowHeight > 265) { doc.addPage(); y = 20; drawHeader(y); y += 12; }
        doc.text(description, 19, y);
        doc.text(String(line.quantity), 116, y, { align: "right" });
        doc.text(formatMoney(line.unit_price_minor, quotation.currency_code, locale), 151, y, { align: "right" });
        doc.text(formatMoney(line.line_total_minor, quotation.currency_code, locale), 190, y, { align: "right" });
        y += rowHeight + 3;
      }
      y += 7;
      if (y > 260) { doc.addPage(); y = 24; }
      doc.setFontSize(10);
      doc.text("Subtotal: " + formatMoney(quotation.subtotal_minor, quotation.currency_code, locale), 16, y); y += 7;
      doc.text("Discount: " + formatMoney(quotation.discount_minor, quotation.currency_code, locale), 16, y); y += 8;
      doc.setFontSize(13); doc.setFont(undefined, "bold");
      if (Number(quotation.tax_minor || 0) > 0) {
        doc.text("Tax: " + formatMoney(quotation.tax_minor, quotation.currency_code, locale), 16, y); y += 7;
      }
      doc.text("Total including tax: " + formatMoney(quotation.total_including_tax_minor ?? quotation.total_minor, quotation.currency_code, locale), 16, y);
      y += 13; doc.setFont(undefined, "normal"); doc.setFontSize(8); doc.setTextColor(100, 100, 100);
      const note = quotation.tax_snapshot?.status === "draft_test" ? "Tax estimate uses a draft baseline rule for testing only. It is not legally verified and must be checked before invoicing." : "This is a quotation only, not an invoice or tax invoice. Tax is an estimate based on the saved workspace country rule and must be confirmed before invoicing.";
      doc.text(doc.splitTextToSize(note, pageWidth - 32), 16, Math.min(y, 280));
      if (quotation.notes) { y += 14; doc.setTextColor(40, 40, 40); doc.text(doc.splitTextToSize("Notes: " + quotation.notes, pageWidth - 32), 16, Math.min(y, 285)); }
      doc.save(`${quotation.quotation_number}.pdf`);
      setNotice(`Downloading quotation ${quotation.quotation_number}…`);
    } catch (pdfError) { setError(pdfError.message || "Could not create quotation PDF."); }
    finally { window.setTimeout(() => setDownloadingQuotationId(""), 1800); }
  };

  return (
    <section className="mt-5 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Sales workspace</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Quotations</h1><p className="mt-1 text-sm text-slate-500">Prepare estimates, track customer decisions and convert accepted quotations into invoice drafts.</p></div>
        <button type="button" className={primary} onClick={() => { setError(""); setShowCreate(true); }}><Plus className="h-4 w-4" /> New quotation</button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Total", totals.all], ["Open", totals.open], ["Accepted", totals.accepted], ["Converted", totals.converted]].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value}</p></div>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-bold text-slate-900">Quotation register</h2><p className="text-xs text-slate-500">Your latest quotations, scoped to this Main Workspace.</p></div>
          {records.length === 0 ? <div className="p-10 text-center"><FileText className="mx-auto h-9 w-9 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-700">No quotations yet</p><p className="mt-1 text-xs text-slate-500">Create your first estimate to get started.</p></div> : (
            <div className="divide-y divide-slate-100">
              {records.map((entry) => {
                const q = entry.quotation;
                return <button key={q.id} type="button" onClick={() => setSelectedId(q.id)} className={`flex w-full items-center justify-between gap-3 px-4 py-4 text-left transition hover:bg-blue-50/50 ${selectedId === q.id ? "bg-blue-50" : "bg-white"}`}>
                  <span className="min-w-0"><span className="block truncate text-sm font-bold text-slate-900">{q.quotation_number}</span><span className="mt-1 block truncate text-xs text-slate-500">{clientName(entry)} · {q.issue_date}</span></span>
                  <span className="shrink-0 text-right"><span className="block text-sm font-bold text-slate-900">{formatMoney(q.total_including_tax_minor ?? q.total_minor, q.currency_code, locale)}</span><span className={`mt-1 inline-flex rounded-full px-2 py-1 text-[10px] font-bold capitalize ${statusTone[q.status] || statusTone.draft}`}>{q.status}</span></span>
                </button>;
              })}
            </div>
          )}
        </div>

        <aside className="rounded-2xl border border-slate-200 bg-white p-4">
          {!selected ? <div className="flex min-h-48 flex-col items-center justify-center text-center"><FileText className="h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-700">Select a quotation</p><p className="mt-1 max-w-xs text-xs text-slate-500">Review details, download its PDF and manage its status here.</p></div> : <>
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-blue-700">Quotation details</p><h2 className="mt-1 break-all text-lg font-bold text-slate-900">{selected.quotation.quotation_number}</h2><p className="mt-1 text-xs text-slate-500">{clientName(selected)}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold capitalize ${statusTone[selected.quotation.status]}`}>{selected.quotation.status}</span></div>
            <div className="mt-4 space-y-2 border-y border-slate-100 py-3 text-sm">
              <div className="flex justify-between gap-3"><span className="text-slate-500">Date</span><span>{selected.quotation.issue_date}</span></div>
              <div className="flex justify-between gap-3"><span className="text-slate-500">Valid until</span><span>{selected.quotation.valid_until || "Not specified"}</span></div>
              <div className="flex justify-between gap-3"><span className="text-slate-500">Line items</span><span>{selected.items?.length || 0}</span></div>
              <div className="flex justify-between gap-3"><span className="text-slate-500">Tax</span><span>{formatMoney(selected.quotation.tax_minor || 0, selected.quotation.currency_code, locale)}</span></div>
              {selected.quotation.tax_snapshot?.status === "draft_test" && <p className="text-[11px] text-amber-700">Draft-test tax rule · not published for production tax invoice issuance</p>}
              <div className="flex justify-between gap-3 font-bold"><span>Total including tax</span><span>{formatMoney(selected.quotation.total_including_tax_minor ?? selected.quotation.total_minor, selected.quotation.currency_code, locale)}</span></div>
            </div>
            <button type="button" className={secondary} disabled={busy}
              onClick={() => copySecureLink(selected.quotation.id)}>Copy secure link</button>
            {selected.quotation.notes && <p className="mt-3 text-xs leading-5 text-slate-600">{selected.quotation.notes}</p>}
            <button type="button" className={secondary + " mt-4 w-full"} disabled={downloadingQuotationId === selected.quotation.id} onClick={() => downloadPdf(selected)}><Download className={`h-4 w-4 ${downloadingQuotationId === selected.quotation.id ? "animate-pulse" : ""}`} /> {downloadingQuotationId === selected.quotation.id ? "Downloading…" : "Download PDF"}</button>
            {selected.quotation.status === "draft" && <button type="button" className={primary + " mt-2 w-full flex-nowrap whitespace-nowrap"} disabled={busy} onClick={() => changeStatus("sent")}><Send className="h-4 w-4 shrink-0" /><span className="whitespace-nowrap">Mark as sent</span></button>}
            {["draft", "sent"].includes(selected.quotation.status) && <div className="mt-2 grid grid-cols-2 gap-2"><button type="button" className={secondary} disabled={busy} onClick={() => changeStatus("accepted")}><CheckCircle2 className="h-4 w-4" /> Accept</button><button type="button" className={secondary} disabled={busy} onClick={() => changeStatus("rejected")}><XCircle className="h-4 w-4" /> Reject</button></div>}
            {selected.quotation.status === "accepted" && <button type="button" className={primary + " mt-2 w-full flex-nowrap whitespace-nowrap"} disabled={busy} onClick={convertToInvoice}><span className="whitespace-nowrap">Convert to invoice draft</span><ArrowRight className="h-4 w-4 shrink-0" /></button>}
            {selected.quotation.status === "converted" && <p className="mt-3 rounded-xl bg-blue-50 p-3 text-xs font-medium text-blue-800">Converted successfully. Open Sales → Invoices to review the invoice draft before issuing.</p>}
            <p className="mt-3 text-[11px] leading-5 text-slate-500">A quotation is not an invoice, does not create a receivable and cannot accept payments. Its tax breakdown is a quotation estimate only.</p>
          </>}
        </aside>
      </div>

      {showCreate && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}>
        <form onSubmit={createQuotation} className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-violet-700">New sales document</p><h2 className="mt-1 text-xl font-bold text-slate-900">Create quotation</h2><p className="mt-1 text-xs text-slate-500">Currency follows your Main Workspace settings: {currency}.</p></div><button type="button" onClick={() => setShowCreate(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">Close</button></div>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600 sm:col-span-1">Customer<select className={field + " mt-1"} value={form.client_id} onChange={(event) => setForm({ ...form, client_id: event.target.value })}><option value="">Walk-in / not selected</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600">Quotation date<input required type="date" className={field + " mt-1"} value={form.issue_date} onChange={(event) => setForm({ ...form, issue_date: event.target.value })} /></label>
            <label className="text-xs font-semibold text-slate-600">Valid until<input type="date" min={form.issue_date} className={field + " mt-1"} value={form.valid_until} onChange={(event) => setForm({ ...form, valid_until: event.target.value })} /></label>
          </div>
          <div className="mt-5"><div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">Items and pricing</h3><span className="text-xs text-slate-500">{currency}</span></div>
            <div className="mt-2 space-y-3">{form.items.map((item, index) => <div key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_0.7fr_1fr_1fr_auto]">
              <input required aria-label="Description" className={field} placeholder="Description" value={item.description} onChange={(event) => updateItem(index, "description", event.target.value)} />
              <input required aria-label="Quantity" min="0.0001" step="0.0001" type="number" className={field} placeholder="Qty" value={item.quantity} onChange={(event) => updateItem(index, "quantity", event.target.value)} />
              <input required aria-label="Unit price" min="0" step="any" type="number" className={field} placeholder="Unit price" value={item.unit_price} onChange={(event) => updateItem(index, "unit_price", event.target.value)} />
              <input aria-label="Discount" min="0" step="any" type="number" className={field} placeholder="Discount" value={item.discount} onChange={(event) => updateItem(index, "discount", event.target.value)} />
              <button type="button" disabled={form.items.length === 1} onClick={() => setForm((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }))} className="min-h-10 rounded-lg px-3 text-xs font-semibold text-rose-600 disabled:opacity-30">Remove</button>
            </div>)}</div>
            <button type="button" disabled={form.items.length >= 100} className={secondary + " mt-3"} onClick={addItem}><Plus className="h-4 w-4" /> Add line item</button>
          </div>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Notes<textarea rows={3} maxLength={4000} className={field + " mt-1"} placeholder="Optional scope, delivery or payment terms" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
          {countryCode === "IN" && <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">GST rate<select className={field + " mt-1"} value={form.tax_code} onChange={(event)=>setForm({...form,tax_code:event.target.value,tax_treatment:event.target.value==="GST_0"?"zero-rated":event.target.value==="GST_5"?"reduced":"standard"})}>{[["GST_0","0%"],["GST_5","5%"],["GST_12","12%"],["GST_18","18%"],["GST_28","28%"]].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600">Place of supply<select className={field + " mt-1"} value={form.india_supply_type} onChange={(event)=>setForm({...form,india_supply_type:event.target.value})}><option value="INTRA">Same state · CGST + SGST</option><option value="INTER">Different state · IGST</option></select></label>
          </div>}
          {countryCode === "CA" && <label className="mt-4 block text-xs font-semibold text-slate-600">Destination province / territory<select required className={field + " mt-1"} value={form.tax_jurisdiction_id} onChange={(event)=>setForm({...form,tax_jurisdiction_id:event.target.value})}><option value="">Select province</option>{["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"].map((x)=><option key={x}>{x}</option>)}</select></label>}
          {countryCode === "US" && <label className="mt-4 block text-xs font-semibold text-slate-600">Destination state<select required className={field + " mt-1"} value={form.tax_jurisdiction_id} onChange={(event)=>setForm({...form,tax_jurisdiction_id:event.target.value})}><option value="">Select state</option>{["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"].map((x)=><option key={x}>{x}</option>)}</select></label>}
          {["GB","AE","AU","SG"].includes(countryCode) && <label className="mt-4 block text-xs font-semibold text-slate-600">Tax treatment<select className={field + " mt-1"} value={form.tax_treatment} onChange={(event)=>setForm({...form,tax_treatment:event.target.value,tax_category:event.target.value==="standard"?"standard-rated":""})}>
            <option value="standard">Standard rate</option>
            {countryCode === "GB" && <option value="reduced">Reduced rate · qualifying domestic fuel/power</option>}
            <option value="zero-rated">{countryCode === "AU" ? "GST-free · qualifying basic food" : "Zero-rated · qualifying supplies"}</option>
          </select></label>}
          {["GB","AE","AU","SG"].includes(countryCode) && form.tax_treatment !== "standard" && <label className="mt-4 block text-xs font-semibold text-slate-600">Exact tax category<select required className={field + " mt-1"} value={form.tax_category} onChange={(event)=>setForm({...form,tax_category:event.target.value})}>
            <option value="">Select qualifying category</option>
            {countryCode === "GB" && form.tax_treatment === "reduced" && <option value="GB_REDUCED_DOMESTIC_FUEL_POWER">Domestic fuel and power</option>}
            {countryCode === "GB" && form.tax_treatment === "zero-rated" && <><option value="GB_ZERO_RATED_BOOKS_PRINTED_MATTER">Books and printed matter</option><option value="GB_ZERO_RATED_CHILDRENS_CLOTHING">Children's clothing and footwear</option></>}
            {countryCode === "AE" && <option value="AE_ZERO_RATED_EXPORTS">Qualifying exports outside GCC</option>}
            {countryCode === "AU" && <option value="AU_GST_FREE_BASIC_FOOD">Qualifying basic food</option>}
            {countryCode === "SG" && <option value="SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES">Exports / international services</option>}
          </select></label>}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-700">Tax is calculated from your Workspace country ({account?.country_code || "not set"}) and the effective Supabase tax rule. Draft baseline rules are marked as testing-only.</div>
          {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" className={secondary} onClick={() => setShowCreate(false)}>Cancel</button><button type="submit" className={primary} disabled={busy}>{busy ? "Saving…" : "Save quotation draft"}</button></div>
        </form>
      </div>}
    </section>
  );
}
