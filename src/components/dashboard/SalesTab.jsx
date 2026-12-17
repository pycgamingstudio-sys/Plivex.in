import PageShell from "@/components/PageShell";
import InvoiceNavigation from "@/components/invoice/InvoiceNavigation";
import { copyQuotationShareLink } from "@/lib/invoiceShare";
import PdfActionButton from "@/components/PdfActionButton";
import PdfShareDialog from "@/components/PdfShareDialog";
import usePdfShare from "@/lib/usePdfShare";
import { downloadPdfFile } from "@/lib/pdfFileActions";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import QuotationModal from "@/components/dashboard/sales/QuotationModal.jsx";
import { backend as db, supabase } from '@/api/backendClient';

import { useEffect, useMemo, useState } from "react";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Eye, Trash2, Ban, ArrowRight, X, Search, ChevronDown, ChevronRight, FileText, CheckCircle2, Clock, Receipt as ReceiptIcon, RotateCcw, Bell, Printer, CreditCard } from "lucide-react";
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
  const recordedCurrency = (record) => String(record?.currency || record?.currencyCode || "").trim().toUpperCase();
  const amountInRecordedCurrency = (amount, currency) => /^[A-Z]{3}$/.test(String(currency || "").trim().toUpperCase())
    ? money2(amount, String(currency).trim().toUpperCase())
    : "Currency not recorded";
  const invoiceAmount = (record) => amountInRecordedCurrency(record?.total, recordedCurrency(record));
  const { role, isAccountant, canAccessRoute } = useRole();
  const [sub, setSub] = useState(initialSub === "quotations" ? "quotations" : "invoices");
  useEffect(() => {
    if (initialSub) setSub(initialSub === "quotations" ? "quotations" : "invoices");
  }, [initialSub]);
  const [invoices, setInvoices] = useState(() => loadList(KEYS.history, { includeCancelled: true }));
  const [quotations, setQuotations] = useState(() => loadList(KEYS.quotations));
  const [legacyPaylog] = useState(() => loadList(KEYS.paymentLogs));
  const [paymentRows, setPaymentRows] = useState([]);
  const [paymentLoadError, setPaymentLoadError] = useState("");
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const canRecordPayments = ["admin", "manager"].includes(role);
  const [view, setView] = useState(null);
  const [qOpen, setQOpen] = useState(false);
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const sharing = usePdfShare();
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => { if (intent === "new-quotation") { setSub("quotations"); setQOpen(true); onConsumeIntent(); } }, [intent]);

  useEffect(() => {
    let active = true;
    if (!user?.workspace_id || !["admin", "manager", "accountant"].includes(role)) { setPaymentRows([]); return () => { active = false; }; }
    supabase.from("invoice_payments")
      .select("id,invoice_id,amount_minor,currency_code,payment_date,method,reference,notes,created_at")
      .eq("workspace_id", user.workspace_id)
      .order("payment_date", { ascending: false })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { setPaymentLoadError(error.message || "Payment history could not be loaded."); return; }
        setPaymentLoadError("");
        setPaymentRows(Array.isArray(data) ? data : []);
      });
    return () => { active = false; };
  }, [user?.workspace_id, role]);

  const amountPaidFor = (it) => {
    const ledgerMinor = paymentRows.filter((payment) => payment.invoice_id === it.id)
      .reduce((sum, payment) => sum + Number(payment.amount_minor || 0), 0);
    const storedMinor = Number(it.amountPaidMinor ?? it.amount_paid_minor ?? 0);
    if (Math.max(ledgerMinor, storedMinor) > 0) return Math.max(ledgerMinor, storedMinor) / 100;
    if (it.status === "Paid" || (!it.isServerIssued && legacyPaylog.some((log) => log.status === "paid" && log.invoiceNumber === it.number))) return Number(it.total || 0);
    return 0;
  };
  const remainingAmountFor = (it) => Math.max(0, Number(it.total || 0) - amountPaidFor(it));
  const statusOf = (it) => {
    if (it.status === "Cancelled") return "Cancelled";
    const paid = amountPaidFor(it);
    const total = Number(it.total || 0);
    if (it.status === "Paid" || (total > 0 && paid >= total - 0.005)) return "Paid";
    return paid > 0 ? "Partially Paid" : "Pending";
  };
  const logsForInvoice = (it) => {
    const saved = paymentRows.filter((payment) => payment.invoice_id === it.id).map((payment) => ({
      id: payment.id, date: payment.payment_date, method: payment.method, status: "paid",
      amount: Number(payment.amount_minor || 0) / 100, currency: payment.currency_code,
    }));
    return saved.length ? saved : (it.isServerIssued || role === "employee" ? [] : legacyPaylog.filter((log) => log.invoiceNumber === it.number));
  };

  const filteredInv = useMemo(() => invoices.filter((it) => {
    const hay = `${it.clientName} ${it.number} ${it.businessName}`.toLowerCase();
    if (q && !hay.includes(q.toLowerCase())) return false;
    if (from && new Date(it.issueDate) < new Date(from)) return false;
    if (to && new Date(it.issueDate) > new Date(to)) return false;
    if (statusFilter !== "all" && statusOf(it) !== statusFilter) return false;
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [invoices, q, from, to, statusFilter, paymentRows, legacyPaylog]);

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

  const cancelInv = (id) => { const record = invoices.find((item) => item.id === id); if (!record) return; if (amountPaidFor(record) > 0) { toast({ title: "Invoice has recorded payments", description: "Create a credit or correction document instead of cancelling an invoice with payments.", variant: "destructive" }); return; } if (!window.confirm(`Cancel invoice ${record.number || ""} for ${record.clientName || "this client"}? It will be marked Cancelled and retained for tax and audit records.`)) return; setInvoices(removeItem(KEYS.history, id)); setExpanded(null); };
  const delQuo = (id) => { const record = quotations.find((item) => item.id === id); if (!window.confirm(`Delete quotation ${record?.number || ""} for ${record?.clientName || "this client"}? This cannot be undone.`)) return; setQuotations(removeItem(KEYS.quotations, id)); setExpanded(null); };
  const sendReminder = async (it) => {
    const clients = loadList(KEYS.clients);
    const match = clients.find((c) => (c.name || "").toLowerCase() === (it.clientName || "").toLowerCase());
    const email = (match && match.email) || window.prompt(`Enter client email to send a payment reminder for ${it.clientName || it.number}:`);
    if (!email) return;
    if (!/^[A-Z]{3}$/.test(recordedCurrency(it))) { alert("This invoice has no recorded currency. Review it before sending a payment reminder."); return; }
    const es = loadState("invoicepulse:emailSettings", {});
    try {
      await db.functions.invoke("sendPaymentReminder", { to: email, clientName: it.clientName, invoiceNumber: it.number, amount: amountInRecordedCurrency(remainingAmountFor(it), recordedCurrency(it)), dueDate: it.dueDate, senderEmail: es.senderEmail, appPassword: es.appPassword });
      alert("Payment reminder sent to " + email);
    } catch (e) {
      const msg = e?.response?.data?.error || e?.message || "Failed to send reminder";
      alert("Reminder failed: " + msg);
    }
  };
  const convert = (qt) => {
    if (!requestAction()) return;
    const draft = loadState(KEYS.draft, {});
    const usePercentDiscount = Number(qt.pctDiscount || 0) > 0;
    const shippingNote = Number(qt.shipping || 0) > 0
      ? `Shipping from quotation: ${Number(qt.shipping).toFixed(2)} ${qt.currency || qt.currencyCode || draft.currency || ""}. Add it as a separate invoice line after confirming its tax treatment.`
      : "";
    saveState(KEYS.draft, {
      ...draft,
      id: null,
      globalDraftRequestId: null,
      client: { ...draft.client, name: qt.clientName, email: qt.clientEmail || draft.client?.email || "" },
      number: qt.number,
      items: qt.items || draft.items,
      taxRate: qt.taxRate ?? draft.taxRate,
      globalTax: qt.taxContext || null,
      quotationTaxEstimate: qt.taxEstimate || null,
      quotationId: qt.id || null,
      discountType: usePercentDiscount ? "percent" : "flat",
      discount: usePercentDiscount ? Number(qt.pctDiscount) : Number(qt.flatDiscount ?? (Number(qt.taxEstimate?.discountMinor || 0) / 100)),
      notes: [draft.notes, qt.notes, shippingNote].filter(Boolean).join("\n"),
    });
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
        subtotal, discount, shipping, tax: estimate ? estimate.taxMinor / 100 : Math.max(0, subtotal - discount) * Number(record.taxRate || 0) / 100,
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
    if (!printWindow) { alert("Allow pop-ups to open the quotation PDF for printing."); return; }
    try {
      const blob = await getQuotationPdf(qt);
      const url = URL.createObjectURL(blob);
      printWindow.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (error) {
      printWindow.close();
      alert(error?.message || "Could not prepare the quotation for printing.");
    }
  };
  const saveQuotation = (qt) => {
    if (!requestAction()) return;
    const next = [qt, ...quotations];
    setQuotations(next); saveList(KEYS.quotations, next, { sync: false }); setQOpen(false);
    trackStaffAction({ label: `Quotation ${qt.number} created for ${qt.clientName}`, type: "quotation" });
  };
  const requestSignature = async record => {
    const id = await persistedRecordId(record.id);
    if (!id) { alert("Save this record online before requesting a signature."); return; }
    const params = new URLSearchParams({source:sub === "invoices" ? "invoice" : "quotation",id});
    navigate("/workspace/contracts?" + params);
  };
  const resetFilters = () => { setQ(""); setFrom(""); setTo(""); setStatusFilter("all"); setPage(1); };
  const activeFilterCount = [q.trim(), from, to, statusFilter !== "all" ? statusFilter : ""].filter(Boolean).length;
  const toggleStatus = (it) => {
    if (sub !== "quotations") return;
    const currentStatus = it.status === "sent" ? "Sent" : "Draft";
    const nextStatus = currentStatus === "Sent" ? "Draft" : "Sent";
    if (!window.confirm(`Change quotation ${it.number || ""} from ${currentStatus} to ${nextStatus}?`)) return;
    const updated = quotations.map((x) => (x.id === it.id ? { ...x, status: nextStatus.toLowerCase() } : x));
    setQuotations(updated); saveList(KEYS.quotations, updated);
  };

  const paidCount = invoices.filter((it) => statusOf(it) === "Paid").length;
  const pendingCount = invoices.filter((it) => ["Pending", "Partially Paid"].includes(statusOf(it))).length;
  const currencyTotals = (records, amountOf = (record) => Number(record.total || 0)) => {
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
  const totalInvoiced = currencyTotals(invoices.filter((it) => statusOf(it) !== "Cancelled"));
  const totalPaid = currencyTotals(invoices, amountPaidFor);
  const totalPending = currencyTotals(invoices.filter((it) => statusOf(it) !== "Cancelled"), remainingAmountFor);
  const totalQuotes = quotations.length;

  async function recordInvoicePayment(invoice, form, idempotencyKey) {
    setPaymentLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("record-invoice-payment", {
        body: {
          workspace_id: user?.workspace_id,
          invoice_id: invoice.id,
          amount_minor: Math.round(Number(form.amount) * 100),
          currency_code: recordedCurrency(invoice),
          payment_date: form.date,
          method: form.method,
          reference: form.reference,
          notes: form.notes,
          idempotency_key: idempotencyKey,
        },
      });
      if (error) {
        let message = error.message || "Payment could not be recorded.";
        try {
          const response = await error.context?.clone?.json();
          if (typeof response?.error === "string") message = response.error;
        } catch { /* retain SDK message */ }
        throw new Error(message);
      }
      if (!data?.ok || !data?.invoice || !data?.payment) throw new Error(data?.error || "Payment could not be recorded.");
      const updated = invoices.map((item) => item.id === invoice.id ? {
        ...item,
        amountPaidMinor: Number(data.invoice.amount_paid_minor || 0),
        status: data.invoice.status || item.status,
      } : item);
      setInvoices(updated);
      saveList(KEYS.history, updated, { sync: false });
      setPaymentRows((current) => [data.payment, ...current.filter((item) => item.id !== data.payment.id)]);
      setPaymentInvoice(null);
      toast({
        title: data.duplicate ? "Payment already recorded" : "Payment recorded",
        description: amountInRecordedCurrency(Number(data.payment.amount_minor || 0) / 100, data.payment.currency_code) + " added to invoice " + invoice.number + ".",
      });
      return true;
    } catch (error) {
      toast({ title: "Payment not recorded", description: error?.message || "Please try again.", variant: "destructive" });
      return false;
    } finally {
      setPaymentLoading(false);
    }
  }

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
        <SummaryCard label="Total Invoiced" value={totalInvoiced} gradient="bg-gradient-to-br from-[#1749D8] to-[#123BB0]" icon={ReceiptIcon} badge={`${invoices.length} inv`} />
        <SummaryCard label="Paid" value={totalPaid} gradient="bg-gradient-to-br from-[#059669] to-[#10B981]" icon={CheckCircle2} badge={`${paidCount} paid`} />
        <SummaryCard label="Outstanding" value={totalPending} gradient="bg-gradient-to-br from-[#D97706] to-[#F59E0B]" icon={Clock} badge={`${pendingCount} due`} />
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
                <option value="Paid">Paid</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Pending">Pending</option>
                <option value="Cancelled">Cancelled</option>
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

        {activeFilterCount > 0 && <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5"><span className="text-[11px] font-semibold text-slate-600">Active filters · {activeFilterCount}</span>{q.trim() && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">Search: {q.trim()}</span>}{from && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">From {dateLabel(from)}</span>}{to && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">To {dateLabel(to)}</span>}{statusFilter !== "all" && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700">{statusFilter}</span>}<button onClick={resetFilters} className="ml-auto text-[11px] font-semibold text-[#1749D8] hover:underline">Clear filters</button></div>}
        {list.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-10 text-center"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-[#1749D8]"><ReceiptIcon className="h-5 w-5" /></span><h3 className="mt-3 text-[14px] font-bold text-slate-900">{activeFilterCount ? "No matching records" : sub === "invoices" ? "No invoices yet" : "No quotations yet"}</h3><p className="mt-1 max-w-sm text-[12px] leading-relaxed text-slate-600">{activeFilterCount ? "Try adjusting your search or filters to find the record you need." : sub === "invoices" ? "Create your first invoice to start tracking sales and payments." : "Create a quotation to share an estimate with your client."}</p><div className="mt-4 flex flex-wrap justify-center gap-2">{activeFilterCount > 0 && <button onClick={resetFilters} className="min-h-9 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button>}{!activeFilterCount && (sub === "invoices" ? !isAccountant && <button onClick={() => navigate("/invoice-builder")} className={btnAccent}><Plus className="h-3.5 w-3.5" />Create invoice</button> : <button onClick={() => setQOpen(true)} className={btnAccent}><Plus className="h-3.5 w-3.5" />Create quotation</button>)}</div></div>
        ) : (
          <div className="hidden overflow-x-auto md:block">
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
                  const logs = logsForInvoice(it);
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
                        <td className="px-3 py-3 text-slate-500">{dateLabel(sub === "invoices" ? it.issueDate : it.date)}</td>
                        <td className="px-3 py-3 text-right font-bold text-slate-900">{invoiceAmount(it)}</td>
                        <td className="px-3 py-3">{sub === "invoices" ? <span className={statusBadge(statusOf(it))}>{statusOf(it)}</span> : <button onClick={() => toggleStatus(it)} title="Change quotation status" aria-label={`Change status from ${it.status === "sent" ? "Sent" : "Draft"}`} className={statusBadge(it.status === "sent" ? "Sent" : "Draft") + " cursor-pointer transition-opacity hover:opacity-80"}>{it.status === "sent" ? "Sent" : "Draft"}</button>}</td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {sub === "invoices" ? (
                              <>
                                <button onClick={() => setView(it)} title="View invoice" className="rounded-lg border border-[#E5E7EB] p-1.5 text-slate-500 hover:bg-slate-50" aria-label="View invoice"><Eye className="h-3.5 w-3.5" /></button>
                                {documentActions(it)}
                                {canRecordPayments && it.isServerIssued && remainingAmountFor(it) > 0 && statusOf(it) !== "Paid" && statusOf(it) !== "Cancelled" && !it.isDraft && <button onClick={() => setPaymentInvoice(it)} title="Record payment" aria-label="Record payment" className="rounded-lg border border-[#E5E7EB] p-1.5 text-emerald-700 hover:bg-emerald-50"><CreditCard className="h-3.5 w-3.5" /></button>}
                              {statusOf(it) !== "Paid" && statusOf(it) !== "Cancelled" && <button onClick={() => sendReminder(it)} className="rounded-lg border border-[#E5E7EB] p-1.5 text-[#1749D8] hover:bg-slate-50" aria-label="Send payment reminder"><Bell className="h-3.5 w-3.5" /></button>}
                              </>
                            ) : (
                              <>
                                {documentActions(it)}
                                <button onClick={() => printQuotation(it)} title="Print quotation PDF" aria-label="Print quotation PDF" className="rounded-lg border border-[#E5E7EB] p-1.5 text-slate-600 hover:bg-slate-50"><Printer className="h-3.5 w-3.5" /></button>
                                <button onClick={() => convert(it)} className="inline-flex items-center gap-1 rounded-lg bg-[#1749D8] px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-[#123BB0]"><ArrowRight className="h-3 w-3" />Convert</button>
                              </>
                            )}
                            <button onClick={() => (sub === "invoices" ? cancelInv(it.id) : delQuo(it.id))} title={sub === "invoices" ? "Cancel invoice" : "Delete quotation"} className="rounded-lg border border-[#E5E7EB] p-1.5 text-red-500 hover:bg-red-50" aria-label={sub === "invoices" ? "Cancel invoice" : "Delete quotation"}>{sub === "invoices" ? <Ban className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}</button>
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
                                  <p className="rounded-lg bg-white px-3 py-2 text-[11px] text-slate-400">{role === "employee" ? "Payment details are restricted to finance roles." : statusOf(it) === "Paid" && it.isServerIssued ? "Marked paid before the payment ledger was introduced; transaction details are unavailable." : "No payments recorded yet."}</p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {logs.map((l) => (
                                      <div key={l.id} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-1.5 text-[11px]">
                                        <span className="text-slate-700">{dateLabel(l.date)} · {l.method || "—"}</span>
                                        <span className="font-semibold text-slate-800">{l.amount !== undefined ? amountInRecordedCurrency(l.amount, l.currency || recordedCurrency(it)) : "Manual log"}</span>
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

        {list.length > 0 && <div className="space-y-2.5 p-3 md:hidden">{rows.map((it) => { const open = expanded === it.id; const logs = logsForInvoice(it); const status = sub === "invoices" ? statusOf(it) : (it.status === "sent" ? "Sent" : "Draft"); return <article key={it.id} className="rounded-xl border border-[#E8E7EF] bg-gradient-to-br from-white to-[#FAF9FF] p-3.5 shadow-[0_1px_2px_rgba(24,24,40,.03)]"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words text-[13px] font-bold text-slate-900">{it.clientName || "Client"}</p><p className="mt-0.5 font-mono-ui text-[10px] text-slate-500">{it.number || "—"}</p></div><p className="shrink-0 text-right text-[13px] font-bold tabular-nums text-slate-900">{invoiceAmount(it)}</p></div><div className="mt-2.5 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-slate-600">{dateLabel(sub === "invoices" ? it.issueDate : it.date)}</span>{sub === "invoices" ? <span className={statusBadge(status)}>{status}</span> : <button onClick={() => toggleStatus(it)} title="Change quotation status" className={statusBadge(status) + " cursor-pointer"}>{status}</button>}</div><div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3"><button onClick={()=>requestSignature(it)} className="text-xs text-violet-700 underline">Send for signature</button>{sub === "invoices" ? <><button onClick={() => setView(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-700"><Eye className="h-3.5 w-3.5" />View</button>{documentActions(it, true)}{canRecordPayments && it.isServerIssued && remainingAmountFor(it) > 0 && status !== "Paid" && status !== "Cancelled" && !it.isDraft && <button onClick={() => setPaymentInvoice(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-700"><CreditCard className="h-3.5 w-3.5" />Record payment</button>}{status !== "Paid" && status !== "Cancelled" && <button onClick={() => sendReminder(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-blue-700"><Bell className="h-3.5 w-3.5" />Reminder</button>}</> : <>{documentActions(it, true)}<button onClick={() => printQuotation(it)} aria-label="Print quotation PDF" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-700"><Printer className="h-3.5 w-3.5" />Print</button><button onClick={() => convert(it)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[#1749D8] px-2.5 py-1.5 text-[10px] font-bold text-white"><ArrowRight className="h-3 w-3" />Convert</button></>}<button onClick={() => (sub === "invoices" ? cancelInv(it.id) : delQuo(it.id))} className="col-span-2 inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-rose-100 px-2.5 py-1.5 text-[10px] font-semibold text-rose-700">{sub === "invoices" ? <Ban className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}{sub === "invoices" ? "Cancel invoice" : "Delete quotation"}</button></div>{open && <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3"><div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Line items</p>{(it.items || []).map((li, index) => <div key={index} className="flex items-center justify-between gap-3 py-1 text-[11px]"><span className="min-w-0 text-slate-700">{li.description || "Item"}</span><span className="shrink-0 font-semibold text-slate-900">{li.quantity || 1} × {amountInRecordedCurrency(li.rate, recordedCurrency(it))}</span></div>)}{(!it.items || it.items.length === 0) && <p className="text-[11px] text-slate-500">No item breakdown stored.</p>}</div>{sub === "invoices" && <div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Payment history</p>{logs.length ? logs.map((log) => <div key={log.id} className="flex justify-between gap-3 py-1 text-[11px]"><span className="text-slate-700">{dateLabel(log.date)} · {log.method || "—"}</span><span className="font-semibold text-slate-800">{log.amount !== undefined ? amountInRecordedCurrency(log.amount, log.currency || recordedCurrency(it)) : "Manual log"}</span></div>) : <p className="text-[11px] text-slate-500">{role === "employee" ? "Payment details are restricted to finance roles." : statusOf(it) === "Paid" && it.isServerIssued ? "Marked paid before the payment ledger was introduced; transaction details are unavailable." : "No payments recorded yet."}</p>}</div>}</div>}<button onClick={() => setExpanded(open ? null : it.id)} className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[#1749D8]">{open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{open ? "Hide details" : "Show details"}</button></article>; })}</div>}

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
              <div><p className="text-slate-400">Issue date</p><p className="font-semibold text-slate-700">{dateLabel(view.issueDate)}</p></div>
              <div><p className="text-slate-400">Items</p><p className="font-semibold text-slate-700">{view.itemCount || 0}</p></div>
              <div><p className="text-slate-400">Status</p><span className={statusBadge(statusOf(view))}>{statusOf(view)}</span></div>
              <div><p className="text-slate-400">CGST</p><p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.cgst, recordedCurrency(view))}</p></div>
              <div><p className="text-slate-400">SGST</p><p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.sgst, recordedCurrency(view))}</p></div>
              <div><p className="text-slate-400">IGST</p><p className="font-semibold text-slate-700">{amountInRecordedCurrency(view.igst, recordedCurrency(view))}</p></div>
              <div><p className="text-slate-400">Total</p><p className="font-bold text-[#1749D8]">{invoiceAmount(view)}</p></div>
            </div>
            <button onClick={() => { setView(null); navigate("/invoice-builder"); }} className="mt-4 w-full rounded-xl bg-[#1749D8] py-2.5 text-[12px] font-bold text-white hover:bg-[#123BB0]">Open invoice builder</button>
          </div>
        </div>
      )}

      <PdfShareDialog sharing={sharing} />
      {paymentInvoice && <RecordPaymentModal invoice={paymentInvoice} currency={recordedCurrency(paymentInvoice)} paid={amountPaidFor(paymentInvoice)} remaining={remainingAmountFor(paymentInvoice)} loading={paymentLoading} onClose={() => setPaymentInvoice(null)} onSave={(form, key) => recordInvoicePayment(paymentInvoice, form, key)} />}
      {paymentLoadError && <p role="status" className="mt-2 text-[11px] text-amber-700">Payment history could not be loaded: {paymentLoadError}</p>}
      {qOpen && <QuotationModal onClose={() => setQOpen(false)} onSave={saveQuotation} workspaceId={user?.workspace_id} currencyCode={currencyCode} countryCode={user?.country_code || "IN"} canPremiumDesigns={canAccess("premium_designs")} onLockedDesign={() => openPaywall("Premium quotation designs are available on eligible plans.")} />}
    </div>
    </PageShell>
  );
}



function RecordPaymentModal({ invoice, currency, paid, remaining, loading, onClose, onSave }) {
  const localToday = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const [form, setForm] = useState({
    amount: Number(remaining || 0).toFixed(2),
    date: localToday,
    method: "bank_transfer",
    reference: "",
    notes: "",
  });
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const dialogRef = useDialogA11y(true, onClose);
  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setIdempotencyKey(crypto.randomUUID());
  };
  const amount = Number(form.amount);
  const valid = Number.isFinite(amount) && amount > 0 && amount <= remaining && Boolean(form.date) && Boolean(form.method);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <form ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="record-payment-title" tabIndex={-1}
        onSubmit={(event) => { event.preventDefault(); if (valid && !loading) onSave(form, idempotencyKey); }}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[min(88dvh,720px)] w-full max-w-[460px] overflow-y-auto overscroll-contain rounded-2xl border border-[#E5E7EB] bg-white p-5 text-slate-900 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono-ui text-[10px] uppercase tracking-wider text-[#1749D8]">{invoice.number || "Invoice"}</p>
            <h3 id="record-payment-title" className="mt-1 text-lg font-bold">Record payment received</h3>
            <p className="mt-1 text-[12px] text-slate-500">{invoice.clientName || "Client"} · {currency}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Close payment dialog"><X className="h-4 w-4" /></button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-[11px]">
          <div><p className="text-slate-500">Invoice total</p><p className="mt-0.5 font-bold text-slate-900">{money2(invoice.total, currency)}</p></div>
          <div><p className="text-slate-500">Already received</p><p className="mt-0.5 font-bold text-emerald-700">{money2(paid, currency)}</p></div>
          <div className="col-span-2 border-t border-slate-200 pt-2"><p className="text-slate-500">Remaining balance</p><p className="mt-0.5 text-base font-bold text-slate-900">{money2(remaining, currency)}</p></div>
        </div>

        <div className="mt-4 grid gap-3">
          <label className="block text-[12px] font-semibold text-slate-700">
            Amount received ({currency})
            <input autoFocus type="number" min="0.01" max={remaining} step="0.01" required value={form.amount}
              onChange={(event) => update("amount", event.target.value)} className={inputCls} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-slate-700">
              Payment date
              <input type="date" max={localToday} required value={form.date} onChange={(event) => update("date", event.target.value)} className={inputCls} />
            </label>
            <label className="block text-[12px] font-semibold text-slate-700">
              Method
              <select value={form.method} onChange={(event) => update("method", event.target.value)} className={inputCls}>
                <option value="bank_transfer">Bank transfer</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="upi">UPI</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <label className="block text-[12px] font-semibold text-slate-700">
            Reference (optional)
            <input maxLength={160} value={form.reference} onChange={(event) => update("reference", event.target.value)} placeholder="Transaction or cheque reference" className={inputCls} />
          </label>
          <label className="block text-[12px] font-semibold text-slate-700">
            Notes (optional)
            <textarea maxLength={1000} rows={2} value={form.notes} onChange={(event) => update("notes", event.target.value)} className={inputCls} placeholder="Add a short internal note" />
          </label>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">This records a payment already received. It does not charge the customer or change the issued tax snapshot.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={loading} className="min-h-10 rounded-lg border border-slate-200 px-4 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={!valid || loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1749D8] px-4 text-[12px] font-bold text-white hover:bg-[#123BB0] disabled:cursor-not-allowed disabled:opacity-50">
            {loading ? "Saving payment…" : "Save payment"}
          </button>
        </div>
      </form>
    </div>
  );
}
