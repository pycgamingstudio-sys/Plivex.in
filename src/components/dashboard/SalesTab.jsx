import { getTaxInvoiceFormat } from "@/global/tax/tax-invoice-formats.js";
import { quoteTaxContext } from "@/lib/documentTax";
import PageShell from "@/components/PageShell";
import InvoiceNavigation from "@/components/invoice/InvoiceNavigation";
import { copyQuotationShareLink } from "@/lib/invoiceShare";
import PdfActionButton from "@/components/PdfActionButton";
import PdfShareDialog from "@/components/PdfShareDialog";
import usePdfShare from "@/lib/usePdfShare";
import { downloadPdfFile } from "@/lib/pdfFileActions";
import { useToast } from "@/components/ui/use-toast";
import { celebrate } from "@/lib/identity.mjs";
import { useAuth } from "@/lib/AuthContext";
import QuotationModal from "@/components/dashboard/sales/QuotationModal.jsx";
import { backend as db } from '@/api/backendClient';

import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Eye, Trash2, Ban, ArrowRight, X, Search, ChevronDown, ChevronRight, FileText, CheckCircle2, Clock, Receipt as ReceiptIcon, RotateCcw, Bell, Printer } from "lucide-react";
import { persistedRecordId, KEYS, loadList, saveList, removeItem, loadState, saveState } from "@/lib/stores";
import { inputCls } from "@/lib/ui";
import { money2, dateLabel, btnAccent, subPill, statusBadge } from "@/lib/dashboardData";
import { paginate, totalPages } from "@/lib/paging";
import { usePaywall } from "@/lib/paywall";
import { useRole } from "@/lib/roles";

import { trackStaffAction } from "@/lib/staffTracking";
import SummaryCard from "@/components/dashboard/SummaryCard";
import { createQuotationPdfBlob } from "@/lib/quotationPdf";
import { createInvoicePdfBlob, getInvoicePdfFilename } from "@/lib/invoicePdfShare";


export default function SalesTab({ intent, initialSub, onConsumeIntent }) {
  const { requestAction, requireFeature, limits, usage, remaining, openPaywall, canAccess } = usePaywall();
  const { user } = useAuth();
  const currencyCode = user?.currency_code || "INR";
  const dateLocale = user?.locale_code || "en-IN";
  const recordedCurrency = (record) => String(record?.currency || record?.currencyCode || "").trim().toUpperCase();
  const amountInRecordedCurrency = (amount, currency) => /^[A-Z]{3}$/.test(String(currency || "").trim().toUpperCase())
    ? money2(amount, String(currency).trim().toUpperCase())
    : "Currency not recorded";
  const invoiceAmount = (record) => amountInRecordedCurrency(record?.total, recordedCurrency(record));
  const { isAccountant, canAccessRoute, role } = useRole();
  const [sub, setSub] = useState(initialSub === "quotations" ? "quotations" : "invoices");
  useEffect(() => {
    if (initialSub) setSub(initialSub === "quotations" ? "quotations" : "invoices");
  }, [initialSub]);
  const [invoices, setInvoices] = useState(() => loadList(KEYS.history, { includeCancelled: true }));
  const [quotations, setQuotations] = useState(() => loadList(KEYS.quotations));
  const [paylog] = useState(() => loadList(KEYS.paymentLogs));
  const [view, setView] = useState(null);
  const [qOpen, setQOpen] = useState(false);
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const [requestedInvoice, clearRequested] = useState(() => new URLSearchParams(window.location.search).get("invoice"));
  useEffect(() => {
    const available=requestedInvoice && invoices.find(row=>row.id===requestedInvoice);
    if(!available)return;
    setSub("invoices"); setExpanded(available.id); setQ(available.number || ""); setPage(1); clearRequested(null);
  }, [requestedInvoice, invoices]);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [reminderDialog, setReminderDialog] = useState(null);
  const [paymentDialog, setPaymentDialog] = useState(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const sharing = usePdfShare();
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => { if (intent === "new-quotation") { setSub("quotations"); setQOpen(true); onConsumeIntent(); } }, [intent]);

  const statusOf = (it) => {
    if (it.isDraft || it.status === "Draft") return "Draft";
    if (it.status === "Cancelled") return "Cancelled";
    const paid = Number(it.amountPaid || 0);
    const outstanding = Number(it.outstandingAmount ?? Math.max(0, Number(it.total || 0) - paid));
    if (paid > 0) return outstanding <= 0 ? "Paid" : "Partially paid";
    return it.status === "Paid" ? "Paid · legacy" : "Pending";
  };
  const canRecordPayments = ["admin", "manager", "accountant"].includes(role);
  const openPaymentDialog = (record) => setPaymentDialog({ record, idempotencyKey: crypto.randomUUID() });
  const recordPayment = async (values) => {
    if (!paymentDialog?.record || paymentBusy) return;
    setPaymentBusy(true);
    try {
      const record = paymentDialog.record;
      const { data } = await db.functions.invoke("recordInvoicePayment", {
        invoiceId: record.id, amount: Number(values.amount), currencyCode: recordedCurrency(record),
        countryCode: record.country_code || record.billing_country || user?.country_code || "",
        paymentDate: values.paymentDate, method: values.method, reference: values.reference,
        notes: values.notes, idempotencyKey: paymentDialog.idempotencyKey,
      });
      const payment = {
        id: data.payment.id, amount: Number(data.payment.amount), currencyCode: data.payment.currency_code,
        date: data.payment.payment_date, method: data.payment.method, reference: data.payment.reference || "",
        notes: data.payment.notes || "",
      };
      setInvoices((current) => current.map((item) => item.id === record.id ? {
        ...item, status: data.invoice_status, amountPaid: Number(data.amount_paid),
        outstandingAmount: Number(data.outstanding_amount), payments: [payment, ...(item.payments || [])],
      } : item));
      setPaymentDialog(null);
      celebrate(user?.workspace_id, "First payment recorded");
      toast({ title: "Payment recorded", description: `${amountInRecordedCurrency(payment.amount, payment.currencyCode)} received for invoice ${record.number}.` });
    } catch (error) {
      toast({ title: "Payment could not be recorded", description: error?.message || "Review the details and try again.", variant: "destructive" });
    } finally {
      setPaymentBusy(false);
    }
  };

  const filteredInv = useMemo(() => invoices.filter((it) => {
    const hay = `${it.clientName} ${it.number} ${it.businessName}`.toLowerCase();
    if (q && !hay.includes(q.toLowerCase())) return false;
    if (from && new Date(it.issueDate) < new Date(from)) return false;
    if (to && new Date(it.issueDate) > new Date(to)) return false;
    if (statusFilter !== "all" && statusOf(it) !== statusFilter) return false;
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [invoices, q, from, to, statusFilter, paylog]);

  const filteredQuo = useMemo(() => quotations.filter((qt) => {
    const hay = `${qt.clientName} ${qt.number}`.toLowerCase();
    if (q && !hay.includes(q.toLowerCase())) return false;
    if (from && new Date(qt.date) < new Date(from)) return false;
    if (to && new Date(qt.date) > new Date(to)) return false;
    return true;
  }), [quotations, q, from, to]);

  const list = sub === "invoices" ? filteredInv : filteredQuo;
  const rows = paginate(list, page);
  const pages = totalPages(list);

  const askConfirm = (title, description, action) => setConfirmDialog({ title, description, action });
  const cancelInv = (id) => {
    const record = invoices.find((item) => item.id === id);
    if (!record) return;
    askConfirm("Cancel invoice?", `Invoice ${record.number || ""} will be marked Cancelled and retained for tax and audit records.`, () => {
      setInvoices(removeItem(KEYS.history, id)); setExpanded(null);
    });
  };
  const delQuo = (id) => {
    const record = quotations.find((item) => item.id === id);
    if (!record) return;
    askConfirm("Delete quotation?", `Quotation ${record.number || ""} for ${record.clientName || "this client"} will be deleted. This cannot be undone.`, () => {
      setQuotations(removeItem(KEYS.quotations, id)); setExpanded(null);
    });
  };
  const openReminder = (record) => {
    const match = loadList(KEYS.clients).find((c) => (c.name || "").toLowerCase() === (record.clientName || "").toLowerCase());
    setReminderDialog({ record, email: match?.email || "" });
  };
  const sendReminder = async (it, email) => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast({ title: "Enter a valid client email", description: "Choose or enter the email address linked to this client.", variant: "destructive" });
      return;
    }
    if (!/^[A-Z]{3}$/.test(recordedCurrency(it))) {
      toast({ title: "Invoice currency unavailable", description: "This invoice has no recorded currency. Review it before sending a payment reminder.", variant: "destructive" });
      return;
    }
    try {
      const { error } = await db.functions.invoke("sendPaymentReminder", {
        to: email, clientName: it.clientName, invoiceNumber: it.number,
        amount: Number(it.total), currency: recordedCurrency(it), dueDate: it.dueDate,
      });
      if (error) throw error;
      setReminderDialog(null);
      toast({ title: "Payment reminder sent", description: `Sent to ${email}.` });
    } catch (e) {
      const msg = e?.response?.data?.error || e?.message || "Failed to send reminder";
      toast({ title: "Reminder could not be sent", description: msg, variant: "destructive" });
    }
  };
  const convert = (qt) => {
    if (!requestAction()) return;
    const country = user?.country_code;
    if (!country || !user.currency_code || (qt.countryCode && qt.countryCode !== country)
      || (qt.taxContext && qt.taxContext.countryCode !== country) || recordedCurrency(qt) !== currencyCode) {
      toast({ title: "Check the quotation country and currency before conversion.", variant: "destructive" });
      return;
    }
    const draft = loadState(KEYS.draft, {});
    const context = quoteTaxContext(qt.taxContext, country);
    const items = qt.items.map(item => ({ ...item, gstRate: qt.taxRate ?? 0, unitCode: item.unitCode || "OTH" }));
    const shipping = Number(qt.shipping || 0);
    const commercial = context?.taxMode === "no_tax";
    if (shipping > 0 && commercial) items.push({ id: "shipping", description: "Shipping", quantity: 1, rate: shipping, gstRate: 0, unitCode: "OTH" });
    const shippingNote = shipping > 0 && !commercial
      ? `Shipping from quotation: ${shipping.toFixed(2)} ${currencyCode}. Add it as a separate invoice line after confirming its tax treatment.`
      : "";
    const discount = qt.taxEstimate ? qt.taxEstimate.discountMinor / 100
      : Number(qt.flatDiscount || 0) + items.reduce((sum, i) => sum + Number(i.quantity) * Number(i.rate), 0) * Number(qt.pctDiscount || 0) / 100;
    saveState(KEYS.draft, {
      business: draft.business || { name: "", email: "", phone: "", gstin: "", address: "" },
      design: qt.design || draft.design || "classic", currency: currencyCode, workspaceCountryCode: country,
      id: null, globalDraftRequestId: crypto.randomUUID(), documentStatus: "draft",
      issueDate: new Date().toLocaleDateString("sv-SE"), dueDate: "", number: "",
      client: { name: qt.clientName, email: qt.clientEmail || "", company: "", address: "", phone: "", gstin: "" },
      items, taxRate: qt.taxRate ?? 0, taxMode: context?.indiaSupplyType === "INTER" ? "igst" : "split",
      globalTax: context,
      quotationTaxEstimate: qt.taxEstimate || null,
      quotationId: qt.id || null,
      discountType: "flat", discount, terms: qt.terms || "",
      notes: [qt.notes, shippingNote].filter(Boolean).join("\n"),
    });
    if (shippingNote) toast({ title: "Review shipping before invoicing", description: shippingNote });
    navigate("/invoice-builder");
  };

  const quotationPdfFilename = (qt) => `Plivex_${String(qt.number || "QUOTATION").replace(/[^a-zA-Z0-9]+/g, "-")}.pdf`;
  const getQuotationPdf = async (qt) => {
    const profile = loadState(KEYS.businessProfile, {}) || {};
    const draft = loadState(KEYS.draft, {}) || {};
    return createQuotationPdfBlob({
      ...qt,
      currency: recordedCurrency(qt) || undefined,
      business: {
        name: profile.name || user?.business_name || user?.full_name || "Your business",
        email: profile.email || user?.email || "",
        phone: profile.phone || "",
        gstin: profile.gstin || "",
        address: profile.address || "",
        logo: profile.logo || "",
      },
      design: qt.design || draft.design || "classic",
      countryCode: user?.country_code || "IN",
      locale: user?.locale_code || "en",
    });
  };
  const pdfError = (error, fallback) => toast({
    title: fallback, description: error?.message || "Please try again.", variant: "destructive",
  });

  async function downloadDocument(record, isInvoice) {
    if (downloadingId || sharing.busyKey) return;
    setDownloadingId(record.id);
    try {
      const blob = isInvoice ? await createInvoicePdfBlob(record, currencyCode) : await getQuotationPdf(record);
      downloadPdfFile(blob, isInvoice ? getInvoicePdfFilename(record) : quotationPdfFilename(record));
    } catch (error) {
      pdfError(error, "Could not download the PDF");
    } finally {
      setDownloadingId(null);
    }
  }

  async function shareDocument(record, isInvoice) {
    if (downloadingId || sharing.busyKey) return;
    if (isInvoice && !requireFeature("whatsapp_share", "Invoice sharing requires the Pro plan.")) return;
    if (isInvoice && !/^[A-Z]{3}$/.test(recordedCurrency(record))) {
      pdfError(new Error("Review the saved invoice currency before sharing."), "Invoice currency unavailable");
      return;
    }
    const title = `${isInvoice ? "Invoice" : "Quotation"} ${record.number || ""}`.trim();
    const business = record.business?.name || record.businessName || user?.full_name || "our business";
    const text = `${title} from ${business} · ${invoiceAmount(record)}`;
    try {
      await sharing.start(record.id, async () => {
        const blob = isInvoice ? await createInvoicePdfBlob(record, currencyCode) : await getQuotationPdf(record);
        const filename = isInvoice ? getInvoicePdfFilename(record) : quotationPdfFilename(record);
        return { file: new File([blob], filename, { type: "application/pdf" }), title, text, whatsAppText: text };
      });
    } catch (error) {
      pdfError(error, "Could not prepare the PDF for sharing");
    }
  }

  async function copySecureQuotation(record) {
    try {
      const estimate = record.taxEstimate;
      const subtotal = Number(record.items?.reduce((sum, item) => sum + Number(item.quantity) * Number(item.rate), 0));
      const shipping = Number(record.shipping || 0);
      const discount = estimate ? estimate.discountMinor / 100 : Math.min(subtotal, subtotal * Number(record.pctDiscount || 0) / 100 + Number(record.flatDiscount || 0));
      await copyQuotationShareLink({ quotation: {
        number: record.number, date: record.date, validUntil: record.validUntil, currency: record.currency,
        businessName: record.business?.name, clientName: record.clientName, items: record.items,
        subtotal: estimate ? estimate.subtotalMinor / 100 : subtotal, discount, shipping, tax: estimate ? estimate.taxMinor / 100 : Math.max(0, subtotal - discount) * Number(record.taxRate || 0) / 100,
        total: estimate ? estimate.totalMinor / 100 : Number(record.total), notes: record.notes, terms: record.terms,
      } });
      toast({ title: "Secure quotation link copied" });
    } catch (error) {
      toast({ title: error.message || "Could not copy the quotation link", variant: "destructive" });
    }
  }

  function documentActions(record, mobile = false) {
    const isInvoice = sub === "invoices";
    const kind = isInvoice ? "invoice" : "quotation";
    const disabled = Boolean(downloadingId || sharing.busyKey);
    const base = mobile ? "min-h-10 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold"
      : "min-h-9 justify-center rounded-lg border border-slate-200 px-2";
    return <>
      <PdfActionButton action="download" onClick={() => downloadDocument(record, isInvoice)}
        aria-label={`Download ${kind} PDF`} title={`Download ${kind} PDF`}
        className={`${base} text-slate-700 hover:bg-slate-50`} busy={downloadingId === record.id} disabled={disabled}>{mobile && "PDF"}</PdfActionButton>
      <PdfActionButton action="share" onClick={() => shareDocument(record, isInvoice)}
        aria-label={`Share ${kind} PDF`} title={`Share ${kind} PDF`}
        className={`${base} text-emerald-700 hover:bg-emerald-50`} busy={sharing.busyKey === record.id} disabled={disabled}>{mobile && "Share"}</PdfActionButton>
      {!isInvoice && <button type="button" className={base} disabled={disabled}
        onClick={() => copySecureQuotation(record)}>Copy secure link</button>}
    </>;
  }

  const printQuotation = async (qt) => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) { toast({ title: "Print preview blocked", description: "Allow pop-ups for Plivex to open the quotation PDF." }); return; }
    try {
      const blob = await getQuotationPdf(qt);
      const url = URL.createObjectURL(blob);
      printWindow.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (error) {
      printWindow.close();
      toast({ title: "Could not prepare quotation for printing", description: error?.message || "Please try again.", variant: "destructive" });
    }
  };
  const saveQuotation = (qt) => {
    if (!requestAction()) return;
    const next = [qt, ...quotations];
    setQuotations(next); saveList(KEYS.quotations, next); setQOpen(false);
    trackStaffAction({ label: `Quotation ${qt.number} created for ${qt.clientName}`, type: "quotation" });
  };
  const requestSignature = async record => {
    const id = await persistedRecordId(record.id);
    if (!id) { toast({ title: "Save this record online first", description: "A signature request can only be created for an online record.", variant: "destructive" }); return; }
    const params = new URLSearchParams({source:sub === "invoices" ? "invoice" : "quotation",id});
    navigate("/workspace/contracts?" + params);
  };
  const resetFilters = () => { setQ(""); setFrom(""); setTo(""); setStatusFilter("all"); setPage(1); };
  const activeFilterCount = [q.trim(), from, to, statusFilter !== "all" ? statusFilter : ""].filter(Boolean).length;
  const toggleStatus = (it) => {
    const currentStatus = sub === "invoices" ? statusOf(it) : (it.status === "sent" ? "Sent" : "Draft");
    const nextStatus = sub === "invoices" ? (currentStatus === "Paid" ? "Pending" : "Paid") : (currentStatus === "Sent" ? "Draft" : "Sent");
    askConfirm("Change document status?", `Change ${sub === "invoices" ? "invoice" : "quotation"} ${it.number || ""} from ${currentStatus} to ${nextStatus}?`, () => {
      if (sub === "invoices") {
        const updated = invoices.map((x) => (x.id === it.id ? { ...x, status: nextStatus } : x));
        setInvoices(updated); saveList(KEYS.history, updated);
      } else {
        const updated = quotations.map((x) => (x.id === it.id ? { ...x, status: nextStatus.toLowerCase() } : x));
        setQuotations(updated); saveList(KEYS.quotations, updated);
      }
    });
  };

  const issued = invoices.filter((it) => !["Draft", "Cancelled"].includes(statusOf(it)));
  const paidCount = issued.filter((it) => ["Paid", "Paid · legacy"].includes(statusOf(it))).length;
  const pendingCount = issued.length - paidCount;
  const currencyTotals = (records, amountOf = (record) => record.total) => {
    const totals = new Map();
    records.forEach((record) => {
      const currency = recordedCurrency(record);
      if (!/^[A-Z]{3}$/.test(currency)) return;
      totals.set(currency, (totals.get(currency) || 0) + Number(amountOf(record) || 0));
    });
    const known = [...totals.entries()]
      .sort(([a], [b]) => a === currencyCode ? -1 : b === currencyCode ? 1 : a.localeCompare(b))
      .map(([currency, amount]) => money2(amount, currency))
      .join(" · ");
    const hasUnknown = records.some((record) => !/^[A-Z]{3}$/.test(recordedCurrency(record)));
    return [known, hasUnknown ? "Currency not recorded" : ""].filter(Boolean).join(" · ") || (records.length ? "Currency not recorded" : money2(0, currencyCode));
  };
  const totalInvoiced = currencyTotals(issued);
  const totalPaid = currencyTotals(issued, (it) => it.amountPaid);
  const totalPending = currencyTotals(issued, (it) => it.outstandingAmount ?? Math.max(0, Number(it.total || 0) - Number(it.amountPaid || 0)));
  const totalQuotes = quotations.length;

  return (
    <PageShell title="Sales" subtitle="Manage invoices, quotations and customer-facing documents." icon={ReceiptIcon} group="sell">
      <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[
          { key: "invoices", label: "Invoices this cycle", used: Number(usage.invoices_monthly ?? usage.invoices ?? invoices.length), limit: Number(limits.invoices_monthly ?? limits.invoices ?? 30) },
          { key: "quotations", label: "Quotations this cycle", used: Number(usage.quotations_monthly ?? usage.quotations ?? quotations.length), limit: Number(limits.quotations_monthly ?? limits.quotations ?? 10) },
        ].map((item) => { const pct = item.limit > 0 ? Math.min(100, item.used / item.limit * 100) : 100; return <div key={item.key} className="rounded-xl border border-[#E5E7EB] bg-white p-3"><div className="flex items-center justify-between gap-2 text-xs"><span className="font-semibold text-slate-700">{item.label}</span><span className="font-bold text-slate-600">{item.used}/{item.limit}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${pct >= 100 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-[#1749D8]"}`} style={{ width: `${pct}%` }} /></div>{pct >= 80 && <p className={`mt-1.5 text-[11px] ${pct >= 100 ? "text-rose-600" : "text-amber-600"}`}>{pct >= 100 ? "Plan limit reached" : "Usage limit warning"}</p>}{pct >= 100 && <button onClick={() => openPaywall(`${item.label} limit reached for your current plan.`)} className="mt-2 rounded-lg bg-[#1749D8] px-3 py-1.5 text-xs font-bold text-white">Upgrade</button>}</div>; })}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard label="Total Invoiced" value={totalInvoiced} gradient="bg-gradient-to-br from-[#1749D8] to-[#123BB0]" icon={ReceiptIcon} badge={`${issued.length} inv`} />
        <SummaryCard label="Paid" value={totalPaid} gradient="bg-gradient-to-br from-[#059669] to-[#10B981]" icon={CheckCircle2} badge={`${paidCount} paid`} />
        <SummaryCard label="Pending" value={totalPending} gradient="bg-gradient-to-br from-[#D97706] to-[#F59E0B]" icon={Clock} badge={`${pendingCount} due`} />
        <SummaryCard label="Quotations" value={String(totalQuotes)} gradient="bg-gradient-to-br from-[#2563EB] to-[#3B82F6]" icon={FileText} badge="quotes" />
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E5E7EB] bg-white p-1.5">
        <button onClick={() => { setSub("invoices"); setPage(1); setExpanded(null); }} className={subPill(sub, "invoices")}>All Invoices</button>
        <button onClick={() => { setSub("quotations"); setPage(1); setExpanded(null); }} className={subPill(sub, "quotations")}>Quotations</button>
        {canAccessRoute("/workspace/contracts") && <Link className="inline-flex items-center rounded-xl px-3 py-2 text-xs font-semibold text-[#123BB0] hover:bg-blue-50" to="/workspace/contracts">Contracts</Link>}
      </div>
      {sub === "invoices" && <InvoiceNavigation />}

      <div className="plivex-hover-lift overflow-hidden rounded-2xl border border-[#E8E7EF] bg-white shadow-[0_1px_2px_rgba(24,24,40,.03),0_8px_24px_rgba(24,24,40,.035)]">
        <div className="flex flex-col gap-3 border-b border-[#E8E7EF] bg-[#FCFBFE] p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 items-center gap-2">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search client, invoice no…" className={`${inputCls} pl-9`} />
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className={`${inputCls} w-full min-w-0 flex-1 sm:w-auto sm:min-w-[150px]`} aria-label="From date" />
            <span className="hidden text-slate-300 sm:inline">–</span>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className={`${inputCls} w-full min-w-0 flex-1 sm:w-auto sm:min-w-[150px]`} aria-label="To date" />
            {sub === "invoices" && (
              <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className={`${inputCls} w-auto`}>
                <option value="all">All status</option>
                <option value="Draft">Draft</option>
                <option value="Paid">Paid</option>
                <option value="Partially paid">Partially paid</option>
                <option value="Pending">Pending</option>
                <option value="Paid · legacy">Paid · legacy (unverified)</option>
              </select>
            )}
            <button onClick={resetFilters} className="flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-[11px] font-semibold text-slate-500 hover:bg-slate-50"><RotateCcw className="h-3.5 w-3.5" />Reset</button>
            {sub === "invoices" ? (
              !isAccountant ? <button onClick={() => navigate("/invoice-builder")} className={btnAccent}><Plus className="h-3.5 w-3.5" />New invoice</button> : null
            ) : (
              <button onClick={() => setQOpen(true)} className={btnAccent}><Plus className="h-3.5 w-3.5" />New quotation</button>
            )}
          </div>
        </div>

        {activeFilterCount > 0 && <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5"><span className="text-[11px] font-semibold text-slate-600">Active filters · {activeFilterCount}</span>{q.trim() && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">Search: {q.trim()}</span>}{from && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">From {dateLabel(from, dateLocale)}</span>}{to && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">To {dateLabel(to, dateLocale)}</span>}{statusFilter !== "all" && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">{statusFilter}</span>}<button onClick={resetFilters} className="ml-auto text-[11px] font-semibold text-[#1749D8] hover:underline">Clear filters</button></div>}
        {list.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-10 text-center"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-[#1749D8]"><ReceiptIcon className="h-5 w-5" /></span><h3 className="mt-3 text-[14px] font-bold text-slate-900">{activeFilterCount ? "No matching records" : sub === "invoices" ? "No invoices yet" : "No quotations yet"}</h3><p className="mt-1 max-w-sm text-[12px] leading-relaxed text-slate-600">{activeFilterCount ? "Try adjusting your search or filters to find the record you need." : sub === "invoices" ? "Create your first invoice to start tracking sales and payments." : "Create a quotation to share an estimate with your client."}</p><div className="mt-4 flex flex-wrap justify-center gap-2">{activeFilterCount > 0 && <button onClick={resetFilters} className="min-h-9 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button>}{!activeFilterCount && (sub === "invoices" ? !isAccountant && <button onClick={() => navigate("/invoice-builder")} className={btnAccent}><Plus className="h-3.5 w-3.5" />Create invoice</button> : <button onClick={() => setQOpen(true)} className={btnAccent}><Plus className="h-3.5 w-3.5" />Create quotation</button>)}</div></div>
        ) : (
          <div className="hidden">
            <table className="w-full min-w-[640px] text-left text-[12px]">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="w-8 px-3 py-2.5" />
                  <th className="px-3 py-2.5">Client</th>
                  <th className="px-3 py-2.5">Number</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {rows.map((it) => {
                  const open = expanded === it.id;
                  const logs = sub === "invoices" ? (it.payments || []) : paylog.filter((l) => l.invoiceNumber === it.number);
                  return (
                    <>
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="px-3 py-3">
                          <button onClick={() => setExpanded(open ? null : it.id)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="Expand">
                            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </td>
                        <td className="px-3 py-3 font-bold text-slate-900">{it.clientName || "Client"}</td>
                        <td className="px-3 py-3 font-mono-ui text-slate-500">{it.number || "—"}</td>
                        <td className="px-3 py-3 text-slate-500">{dateLabel(sub === "invoices" ? it.issueDate : it.date, dateLocale)}</td>
                        <td className="px-3 py-3 text-right font-bold text-slate-900">{invoiceAmount(it)}</td>
                        <td className="px-3 py-3"><span aria-label={`Document status: ${sub === "invoices" ? statusOf(it) : (it.status === "sent" ? "Sent" : "Draft")}`} className={statusBadge(sub === "invoices" ? statusOf(it) : (it.status === "sent" ? "Sent" : "Draft"))}>{sub === "invoices" ? statusOf(it) : (it.status === "sent" ? "Sent" : "Draft")}</span></td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {sub === "invoices" ? (
                              <>
                                <button onClick={() => setView(it)} title="View invoice" className="rounded-lg border border-[#E5E7EB] p-1.5 text-slate-500 hover:bg-slate-50" aria-label="View invoice"><Eye className="h-3.5 w-3.5" /></button>
                                {documentActions(it)}
                              {statusOf(it) === "Pending" && <button onClick={() => openReminder(it)} className="rounded-lg border border-[#E5E7EB] p-1.5 text-[#1749D8] hover:bg-slate-50" aria-label="Send payment reminder"><Bell className="h-3.5 w-3.5" /></button>}
                              </>
                            ) : (
                              <>
                                {documentActions(it)}
                                <button onClick={() => printQuotation(it)} title="Print quotation PDF" aria-label="Print quotation PDF" className="rounded-lg border border-[#E5E7EB] p-1.5 text-slate-600 hover:bg-slate-50"><Printer className="h-3.5 w-3.5" /></button>
                                <button onClick={() => convert(it)} className="inline-flex min-w-max shrink-0 whitespace-nowrap items-center gap-1 rounded-lg bg-[#1749D8] px-3 py-1.5 text-[11px] font-bold leading-5 text-white hover:bg-[#123BB0]"><ArrowRight className="h-3 w-3" />Convert</button>
                              </>
                            )}
                            {(sub !== "invoices" || statusOf(it) === "Pending") && <button onClick={() => (sub === "invoices" ? cancelInv(it.id) : delQuo(it.id))} title={sub === "invoices" ? "Cancel invoice" : "Delete quotation"} className="rounded-lg border border-[#E5E7EB] p-1.5 text-red-500 hover:bg-red-50" aria-label={sub === "invoices" ? "Cancel invoice" : "Delete quotation"}>{sub === "invoices" ? <Ban className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}</button>}
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50/60">
                          <td />
                          <td colSpan={6} className="px-3 py-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                              <div>
                                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Line items</p>
                                <div className="space-y-1.5">
                                  {(it.items || []).map((li, i) => (
                                    <div key={i} className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 text-[11px]">
                                      <span className="text-slate-700">{li.description || "Item"}</span>
                                      <span className="font-semibold text-slate-900">{li.quantity || 1} × {amountInRecordedCurrency(li.rate, recordedCurrency(view))}</span>
                                    </div>
                                  ))}
                                  {(!it.items || it.items.length === 0) && <p className="text-[11px] text-slate-400">No item breakdown stored.</p>}
                                </div>
                              </div>
                              <div>
                                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Payment history</p>
                                {logs.length === 0 ? (
                                  <p className="rounded-lg bg-white px-3 py-2 text-[11px] text-slate-400">No payments recorded yet.</p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {logs.map((l) => (
                                      <div key={l.id} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-1.5 text-[11px]">
                                        <span className="min-w-0 text-slate-700">{dateLabel(l.date, dateLocale)} · {l.method || "—"}{l.reference ? ` · ${l.reference}` : ""}</span>
                                        <span className="shrink-0 font-semibold text-emerald-700">{amountInRecordedCurrency(l.amount, l.currencyCode || recordedCurrency(it))}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {list.length > 0 && <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">{rows.map((it) => { const open = expanded === it.id; const logs = sub === "invoices" ? (it.payments || []) : paylog.filter((l) => l.invoiceNumber === it.number); const status = sub === "invoices" ? statusOf(it) : (it.status === "sent" ? "Sent" : "Draft"); return <article key={it.id} className="rounded-xl border border-[#E8E7EF] bg-gradient-to-br from-white to-[#FAF9FF] p-3.5 shadow-[0_1px_2px_rgba(24,24,40,.03)]"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words text-[13px] font-bold text-slate-900">{it.clientName || "Client"}</p><p className="mt-0.5 font-mono-ui text-[10px] text-slate-500">{it.number || "—"}</p></div><p className="shrink-0 text-right text-[13px] font-bold tabular-nums text-slate-900">{invoiceAmount(it)}</p></div><div className="mt-2.5 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-slate-600">{dateLabel(sub === "invoices" ? it.issueDate : it.date, dateLocale)}</span>{sub === "invoices" ? <span className={statusBadge(status)}>{status}</span> : <button onClick={() => toggleStatus(it)} title="Change quotation status" className={statusBadge(status) + " cursor-pointer"}>{status}</button>}</div><div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">{(sub !== "invoices" || !it.isDraft) && <button onClick={()=>requestSignature(it)} className="text-xs text-violet-700 underline">Send for signature</button>}{sub === "invoices" ? <><button onClick={() => setView(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-700"><Eye className="h-3.5 w-3.5" />View</button>{documentActions(it, true)}{["Pending", "Partially paid"].includes(status) && canRecordPayments && !it.isDraft && <button onClick={() => openPaymentDialog(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Record payment</button>}{["Pending", "Partially paid"].includes(status) && <button onClick={() => openReminder(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-blue-700"><Bell className="h-3.5 w-3.5" />Reminder</button>}</> : <>{documentActions(it, true)}<button onClick={() => printQuotation(it)} aria-label="Print quotation PDF" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-700"><Printer className="h-3.5 w-3.5" />Print</button><button onClick={() => convert(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[#1749D8] px-2.5 py-1.5 text-[10px] font-bold text-white"><ArrowRight className="h-3 w-3" />Convert</button></>}{(sub !== "invoices" || statusOf(it) === "Pending") && <button onClick={() => (sub === "invoices" ? cancelInv(it.id) : delQuo(it.id))} className="col-span-2 inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-rose-100 px-2.5 py-1.5 text-[10px] font-semibold text-rose-700">{sub === "invoices" ? <Ban className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}{sub === "invoices" ? "Cancel invoice" : "Delete quotation"}</button>}</div>{open && <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3"><div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Line items</p>{(it.items || []).map((li, index) => <div key={index} className="flex items-center justify-between gap-3 py-1 text-[11px]"><span className="min-w-0 text-slate-700">{li.description || "Item"}</span><span className="shrink-0 font-semibold text-slate-900">{li.quantity || 1} × {amountInRecordedCurrency(li.rate, recordedCurrency(it))}</span></div>)}{(!it.items || it.items.length === 0) && <p className="text-[11px] text-slate-500">No item breakdown stored.</p>}</div>{sub === "invoices" && <div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Payment history</p>{logs.length ? logs.map((log) => <div key={log.id} className="flex justify-between gap-3 py-1 text-[11px]"><span className="min-w-0 text-slate-700">{dateLabel(log.date, dateLocale)} · {log.method || "—"}{log.reference ? ` · ${log.reference}` : ""}</span><span className="shrink-0 font-semibold text-emerald-700">{amountInRecordedCurrency(log.amount, log.currencyCode || recordedCurrency(it))}</span></div>) : <p className="text-[11px] text-slate-500">No payments recorded yet.</p>}</div>}</div>}<button onClick={() => setExpanded(open ? null : it.id)} className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[#1749D8]">{open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{open ? "Hide details" : "Show details"}</button></article>; })}</div>}

        <div className="flex items-center justify-between border-t border-[#E5E7EB] px-4 py-3 text-[11px] text-slate-500">
          <span>{list.length} record{list.length !== 1 ? "s" : ""}</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-semibold text-slate-500 disabled:opacity-40 hover:bg-slate-50">Prev</button>
            <span className="font-mono-ui">Page {page}/{pages}</span>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-semibold text-slate-500 disabled:opacity-40 hover:bg-slate-50">Next</button>
          </div>
        </div>
      </div>

      {view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setView(null)}>
          <div className="w-full max-w-[420px] rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between"><div><p className="font-mono-ui text-[10px] uppercase tracking-wider text-[#1749D8]">{view.number || "INV-000"}</p><h3 className="mt-1 text-lg font-bold text-slate-900">{view.clientName || "Client"}</h3></div><button onClick={() => setView(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
              <div><p className="text-slate-400">Business</p><p className="font-semibold text-slate-700">{view.businessName || "—"}</p></div>
              <div><p className="text-slate-400">Issue date</p><p className="font-semibold text-slate-700">{dateLabel(view.issueDate, dateLocale)}</p></div>
              <div><p className="text-slate-400">Items</p><p className="font-semibold text-slate-700">{view.itemCount || 0}</p></div>
              <div><p className="text-slate-400">Status</p><span className={statusBadge(statusOf(view))}>{statusOf(view)}</span></div>
              {view.invoiceSnapshot?.globalTax?.taxMode !== "no_tax" && (user?.country_code === "IN" ? <>
              <div><p className="text-slate-400">CGST</p><p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.cgst, recordedCurrency(view))}</p></div>
              <div><p className="text-slate-400">SGST</p><p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.sgst, recordedCurrency(view))}</p></div>
              <div><p className="text-slate-400">IGST</p><p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.igst, recordedCurrency(view))}</p></div>
              </> : <div><p className="text-slate-400">{getTaxInvoiceFormat(user?.country_code)?.taxLabel || "Tax"}</p>
                <p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.taxValue, recordedCurrency(view))}</p></div>)}
              <div><p className="text-slate-400">Total</p><p className="font-bold text-[#1749D8]">{invoiceAmount(view)}</p></div>
            </div>
            <button onClick={() => { setView(null); navigate("/invoice-builder"); }} className="mt-4 w-full rounded-xl bg-[#1749D8] py-2.5 text-[12px] font-bold text-white hover:bg-[#123BB0]">Open invoice builder</button>
          </div>
        </div>
      )}

      {confirmDialog && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4" onClick={() => setConfirmDialog(null)}>
        <section role="dialog" aria-modal="true" aria-labelledby="sales-confirm-title" className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl" onClick={event => event.stopPropagation()}>
          <h2 id="sales-confirm-title" className="text-base font-bold text-slate-900">{confirmDialog.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">{confirmDialog.description}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700" onClick={() => setConfirmDialog(null)}>Cancel</button>
            <button type="button" className="min-h-10 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white" onClick={() => { const action = confirmDialog.action; setConfirmDialog(null); action?.(); }}>Confirm</button>
          </div>
        </section>
      </div>}
      {paymentDialog && <RecordInvoicePaymentDialog record={paymentDialog.record} idempotencyKey={paymentDialog.idempotencyKey} busy={paymentBusy} onClose={() => !paymentBusy && setPaymentDialog(null)} onSubmit={recordPayment} />}
      {reminderDialog && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4" onClick={() => setReminderDialog(null)}>
        <form role="dialog" aria-modal="true" aria-labelledby="reminder-title" className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl" onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); sendReminder(reminderDialog.record, reminderDialog.email); }}>
          <h2 id="reminder-title" className="text-base font-bold text-slate-900">Send payment reminder</h2>
          <p className="mt-1 text-sm text-slate-600">Invoice {reminderDialog.record.number} · {reminderDialog.record.clientName}</p>
          <label className="mt-4 block text-sm font-medium text-slate-700">Client email
            <input type="email" required value={reminderDialog.email} onChange={event => setReminderDialog(current => ({ ...current, email: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="accounts@example.com" />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700" onClick={() => setReminderDialog(null)}>Cancel</button>
            <button type="submit" className="min-h-10 rounded-lg bg-[#1749D8] px-3 text-sm font-semibold text-white">Send reminder</button>
          </div>
        </form>
      </div>}
      <PdfShareDialog sharing={sharing} />
      {qOpen && <QuotationModal onClose={() => setQOpen(false)} onSave={saveQuotation} workspaceId={user?.workspace_id} currencyCode={currencyCode} countryCode={user?.country_code || "IN"} canPremiumDesigns={canAccess("premium_designs")} onLockedDesign={() => openPaywall("Premium quotation designs are available on eligible plans.")} />}
    </div>
    </PageShell>
  );
}


function RecordInvoicePaymentDialog({ record, idempotencyKey, busy, onClose, onSubmit }) {
  const today = new Date();
  const localToday = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  const [form, setForm] = useState({
    amount: String(Number(record.outstandingAmount ?? record.total).toFixed(2)),
    paymentDate: localToday, method: "bank_transfer", reference: "", notes: "",
  });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const currency = String(record.currency || "").toUpperCase();
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4" onClick={() => !busy && onClose()}>
      <form role="dialog" aria-modal="true" aria-labelledby="invoice-payment-title" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); onSubmit({ ...form, amount: Number(form.amount), currencyCode: currency, idempotencyKey }); }}>
        <div className="flex items-start justify-between gap-3">
          <div><p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Invoice receipt</p><h2 id="invoice-payment-title" className="mt-1 text-lg font-bold text-slate-900">Record payment</h2><p className="mt-1 text-xs text-slate-500">{record.number} · {record.clientName}</p></div>
          <button type="button" disabled={busy} onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
          <div><p className="text-slate-500">Invoice total</p><p className="mt-1 font-bold text-slate-900">{( /^[A-Z]{3}$/.test(currency) ? money2(record.total, currency) : "Currency not recorded")}</p></div>
          <div><p className="text-slate-500">Outstanding</p><p className="mt-1 font-bold text-emerald-700">{( /^[A-Z]{3}$/.test(currency) ? money2(record.outstandingAmount ?? record.total, currency) : "Currency not recorded")}</p></div>
        </div>
        <label className="mt-4 block text-xs font-semibold text-slate-700">Amount received
          <input required type="number" min="0.01" max={Number(record.outstandingAmount ?? record.total)} step="0.01" value={form.amount} onChange={(event) => set("amount", event.target.value)} className={`${inputCls} mt-1`} />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block text-xs font-semibold text-slate-700">Payment date
            <input required type="date" value={form.paymentDate} onChange={(event) => set("paymentDate", event.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="block text-xs font-semibold text-slate-700">Method
            <select value={form.method} onChange={(event) => set("method", event.target.value)} className={`${inputCls} mt-1`}>
              <option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="cheque">Cheque</option><option value="other">Other</option>
            </select>
          </label>
        </div>
        <label className="mt-3 block text-xs font-semibold text-slate-700">Reference / transaction ID
          <input maxLength={120} value={form.reference} onChange={(event) => set("reference", event.target.value)} className={`${inputCls} mt-1`} placeholder="Optional bank reference, UTR or receipt number" />
        </label>
        <label className="mt-3 block text-xs font-semibold text-slate-700">Notes
          <textarea maxLength={1000} rows={2} value={form.notes} onChange={(event) => set("notes", event.target.value)} className={`${inputCls} mt-1`} placeholder="Optional internal note" />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-40">Cancel</button>
          <button type="submit" disabled={busy || !Number.isFinite(Number(form.amount)) || Number(form.amount) <= 0 || Number(form.amount) > Number(record.outstandingAmount ?? record.total)} className="min-h-10 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Recording…" : "Confirm payment"}</button>
        </div>
      </form>
    </div>
  );
}
