import { downloadInvoicePdf } from "@/lib/invoicePdfDownload";
import { usePaywall } from "@/lib/paywall";
import { RecordTasks } from "@/components/workspace/tasks/WorkspaceTasks";
import PdfActionButton from "@/components/PdfActionButton";
import PdfShareDialog from "@/components/PdfShareDialog";
import usePdfShare from "@/lib/usePdfShare";
import { formatMoney } from "@/lib/currency";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { createRoot } from "react-dom/client";
import { InvoicePreview } from "./Home";
import { History, Ban, Eye } from "lucide-react";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { Switch } from "@/components/ui/switch";
import PageShell from "@/components/PageShell";
import InvoiceNavigation from "@/components/invoice/InvoiceNavigation";
import { KEYS, loadList, removeItem, saveList, saveState } from "@/lib/stores";
import { APP_EDITION, backend, supabase } from "@/api/backendClient";
import GlobalInvoicesPanel from "@/components/global/GlobalInvoicesPanel";
import { createInvoicePdfBlob, getInvoicePdfFilename } from "@/lib/invoicePdfShare";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const money = (v, c = "INR") => formatMoney(Number(v) || 0, c);
const dateLabel = (v, locale = "en-US") => (v ? new Date(v).toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" }) : "—");
const reminderStage = { before_due_2: "2 days before due", due_date: "Due date", overdue_3: "3 days overdue", overdue_7: "7 days overdue", overdue_15: "15 days overdue" };
const reminderStatus = { scheduled: "Scheduled", on_hold: "Queued for automatic sending", sending: "Sending", sent: "Sent", failed: "Retry scheduled", cancelled: "Cancelled" };

export default function InvoiceHistory() {
  const { refreshAccessStatus } = usePaywall();
  const navigate = useNavigate();
  const { user } = useAuth();
  const defaultReminderLanguage = String(user?.locale_code || "en").toLowerCase().startsWith("hi") ? "hi" : "en";
  const { confirm, prompt } = useBrandedDialog();
  const invokeGlobalRecords = useCallback(async (table) => {
    const { data, error } = await supabase.functions.invoke("global-business-records", {
      body:{ workspace_id:user?.workspace_id, table, action:"list", limit:100 },
    });
    if (error) throw error;
    return data;
  }, [user?.workspace_id]);
  const noGlobalRefresh = useCallback(() => {}, []);
  const [items, setItems] = useState(() => loadList(KEYS.history, { includeCancelled: true }));
  const [locationParams, setLocationParams]=useSearchParams();
  const focusedInvoice=locationParams.get("invoice");
  useEffect(()=>{
    if (!focusedInvoice) return;
    const record=items.find(item=>item.id===focusedInvoice);
    if (record) setView(record);
  },[focusedInvoice,items]);
  const [view, setView] = useState(null);
  const viewDialogRef = useDialogA11y(Boolean(view), () => setView(null));
  const filter = ["drafts", "final", "reminders"].includes(locationParams.get("view")) ? locationParams.get("view") : "all";
  const setFilter = value => {
    const next = new URLSearchParams(locationParams);
    if (value === "all") next.delete("view");
    else next.set("view", value);
    setLocationParams(next, { replace: true });
  };
  const [reminderHistory, setReminderHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [reminderEvents, setReminderEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [sendingEventId, setSendingEventId] = useState("");
  const [reminderMessage, setReminderMessage] = useState("");
  const [emailSavingId, setEmailSavingId] = useState("");
  const [downloadingId, setDownloadingId] = useState("");
  const pdfSharing = usePdfShare();
  useEffect(() => {
    const refreshFromWorkspace = (event) => {
      if (!event?.detail?.keys || event.detail.keys.includes("history")) {
        setItems(loadList(KEYS.history, { includeCancelled: true }));
      }
    };
    window.addEventListener("plivex-workspace-data-updated", refreshFromWorkspace);
    return () => window.removeEventListener("plivex-workspace-data-updated", refreshFromWorkspace);
  }, []);
  useEffect(() => {
    let active = true;
    if (APP_EDITION === "global" || !view?.id) { setReminderEvents([]); return undefined; }
    setEventsLoading(true);
    supabase.from("invoice_reminder_events").select("id,stage,scheduled_for,status,sent_at,recipient_email,failure_reason")
      .eq("invoice_id", view.id).order("scheduled_for", { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        setReminderEvents(error ? [] : (data || []));
        setEventsLoading(false);
      });
    return () => { active = false; };
  }, [view?.id, user?.country_code]);
  useEffect(() => {
    let active = true;
    if (filter !== "reminders" || APP_EDITION === "global" || !user?.workspace_id) { setReminderHistory([]); setHistoryError(""); setHistoryLoading(false); return undefined; }
    setHistoryLoading(true); setHistoryError("");
    supabase.from("invoice_reminder_events").select("id,invoice_id,stage,scheduled_for,status,sent_at,recipient_email,failure_reason").eq("workspace_id", user.workspace_id).order("scheduled_for", { ascending: false }).limit(200)
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) { setHistoryError("Could not load reminder history."); setReminderHistory([]); setHistoryLoading(false); return; }
        const events = data || []; const ids = [...new Set(events.map(event => event.invoice_id))];
        if (!ids.length) { setReminderHistory([]); setHistoryLoading(false); return; }
        const { data: invoices, error: invoiceError } = await supabase.from("invoices").select("id,number,client_name,total,currency").eq("workspace_id", user.workspace_id).in("id", ids);
        if (!active) return;
        if (invoiceError) { setHistoryError("Could not load invoice details for reminder history."); setReminderHistory([]); setHistoryLoading(false); return; }
        const byId = new Map((invoices || []).map(invoice => [invoice.id, invoice]));
        setReminderHistory(events.map(event => ({ ...event, invoice: byId.get(event.invoice_id) })).filter(event => event.invoice));
        setHistoryLoading(false);
      }).catch(() => { if (active) { setHistoryError("Could not load reminder history."); setHistoryLoading(false); } });
    return () => { active = false; };
  }, [filter, user?.workspace_id]);
  const visibleItems = filter === "reminders" ? [] : items.filter((item) => filter === "all" || (filter === "drafts" ? item.isDraft : !item.isDraft));
  const cancelInvoice = async (id) => {
    const record = items.find((item) => item.id === id);
    if (!record || !(await confirm(`Cancel invoice ${record.number || ""} for ${record.clientName || "this client"}? It will be marked Cancelled and retained for tax and audit records.`, { title: "Cancel invoice?", confirmLabel: "Cancel invoice", destructive: true }))) return;
    setItems(removeItem(KEYS.history, id));
    if (view && view.id === id) setView(null);
    setReminderMessage("Invoice marked as Cancelled. It remains in your records for tax and audit purposes.");
  };
  const sendConfirmedReminder = async (event) => {
    if (!(await confirm("Please confirm: has the customer still NOT paid this invoice? The reminder email will be sent now.", { title: "Confirm payment reminder?", confirmLabel: "Send reminder" }))) return;
    setSendingEventId(event.id); setReminderMessage("");
    try {
      const result = await backend.functions.invoke("confirmPaymentReminder", { eventId: event.id });
      if (!result?.data?.emailSent) throw new Error(result?.data?.error || "Reminder was not sent.");
      setReminderEvents((prev) => prev.map((item) => item.id === event.id ? { ...item, status: "sent", sent_at: new Date().toISOString() } : item));
      setReminderMessage("Reminder email sent successfully.");
    } catch (error) {
      setReminderMessage(error?.message || "Could not send reminder.");
      setReminderEvents((prev) => prev.map((item) => item.id === event.id ? { ...item, status: "failed" } : item));
    } finally { setSendingEventId(""); }
  };
  const editDraft = (item) => {
    if (!item?.isDraft || !item.invoiceSnapshot || typeof item.invoiceSnapshot !== "object") return;
    const snapshot = {
      ...item.invoiceSnapshot,
      id: item.id,
      number: item.number || item.invoiceSnapshot.number || "",
      issueDate: item.issueDate || item.invoiceSnapshot.issueDate || "",
      dueDate: item.dueDate || item.invoiceSnapshot.dueDate || "",
      currency: item.currency || item.invoiceSnapshot.currency || user?.currency_code || "",
    };
    saveState("invoicepulse-draft", snapshot);
    setView(null);
    navigate("/");
  };
  const updateItem = (id, patch, sync = true) => {
    const next = items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    saveList(KEYS.history, next, { sync });
    setItems(next);
    if (view && view.id === id) setView({ ...view, ...patch });
  };
  const addCustomerEmail = async (it) => {
    const entered = await prompt("Enter the customer's email address:", { title: "Payment reminder recipient", defaultValue: reminderEmail(it) || "", placeholder: "accounts@example.com", confirmLabel: "Continue" });
    if (entered === null) return;
    const email = entered.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setReminderMessage("Please enter a valid customer email address.");
      return;
    }
    setEmailSavingId(it.id);
    setReminderMessage("");
    try {
      const result = await backend.functions.invoke("updateInvoiceClientEmail", { id: it.id, email });
      if (result?.error || result?.data?.error || result?.data?.ok !== true) throw new Error(result?.data?.error || result?.error?.message || "Could not save customer email.");
      const next = items.map((item) => item.id === it.id ? { ...item, clientEmail: email } : item);
      saveList(KEYS.history, next, { sync: false });
      setItems(next);
      if (view?.id === it.id) setView({ ...view, clientEmail: email });
      setReminderMessage("Customer email saved successfully. Auto Reminder can now be enabled.");
    } catch (error) {
      setReminderMessage(error?.message || "Could not save customer email.");
    } finally {
      setEmailSavingId("");
    }
  };
  const shareInvoicePdf = async (it) => {
    if (!it?.invoiceSnapshot && (!Array.isArray(it?.items) || it.items.length === 0)) {
      setReminderMessage("This invoice does not contain enough saved details to create a PDF share.");
      return;
    }
    try {
      await pdfSharing.start(it.id, async () => {
        const blob = await createInvoicePdfBlob(it, user?.currency_code || "INR");
        const title = `Invoice ${it.number || ""}`.trim();
        const text = `Hello ${it.clientName || "there"}, your invoice ${it.number || ""} from ${it.businessName || "our business"} is ready.`;
        return { file: new File([blob], getInvoicePdfFilename(it), { type: "application/pdf" }), title, text, whatsAppText: text };
      });
    } catch (error) {
      setReminderMessage(error?.message || "Could not share this invoice.");
    }
  };
  const downloadOldInvoice = async (it) => {
    if (downloadingId || pdfSharing.busyKey) return;
    setDownloadingId(it.id);
    let root;
    let stage;
    try {
      const saved = it.invoiceSnapshot;
      const hasOriginalSnapshot = saved && typeof saved === "object" && saved.business && saved.client && Array.isArray(saved.items);
      const invoice = hasOriginalSnapshot ? {
        ...saved,
        workspaceCountryCode: saved.workspaceCountryCode || saved.globalTaxProfileSnapshot?.countryCode || user?.country_code,
        workspaceLocaleCode: saved.workspaceLocaleCode || user?.locale_code,
        number: it.number || saved.number || "INV-000",
        issueDate: it.issueDate || saved.issueDate || "",
        dueDate: it.dueDate || saved.dueDate || "",
        currency: it.currency || saved.currency || user?.currency_code || "",
        items: saved.items,
        design: saved.design || "classic",
      } : {
        workspaceCountryCode: user?.country_code,
        workspaceLocaleCode: user?.locale_code,
        business: { name: it.businessName || "", email: "", phone: "", gstin: "", address: "" },
        client: { name: it.clientName || "", company: "", email: it.clientEmail || "", phone: "", gstin: "", address: "" },
        number: it.number || "INV-000",
        issueDate: it.issueDate || "",
        dueDate: it.dueDate || "",
        currency: it.currency || user?.currency_code || "",
        items: (it.items || []).map((item, index) => ({ ...item, id: item.id || `history-item-${index}` })),
        taxRate: Number(it.taxRate) || 0,
        taxMode: it.taxMode || "split",
        discountType: it.discountType || "percent",
        discount: Number(it.discount) || 0,
        notes: it.notes || "",
        terms: it.terms || "",
        design: "classic",
      };
      const supportedDesigns = new Set(["classic", "modern", "minimal", "executive", "elegant"]);
      const design = supportedDesigns.has(invoice.design) ? invoice.design : "classic";

      stage = document.createElement("div");
      stage.style.cssText = "position:fixed;left:0;top:0;width:826px;z-index:-1;pointer-events:none;background:#fff;";
      document.body.appendChild(stage);
      root = createRoot(stage);
      root.render(<InvoicePreview invoice={invoice} design={design} />);

      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (document.fonts?.ready) await document.fonts.ready;
      const source = stage.querySelector("[data-testid='invoice-preview']");
      if (!source) throw new Error("Original invoice preview could not be rendered.");
      await Promise.all([...source.querySelectorAll("img")].map((img) => img.decode?.().catch(() => undefined)));
      const qrImage = source.querySelector('img[alt="UPI payment QR code"]');
      if (qrImage && !qrImage.naturalWidth) throw new Error("UPI QR image could not be loaded. Check your connection and retry the PDF.");
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
      const canvas = await html2canvas(source, {
        // 2x A4 raster is roughly 190 DPI: crisp for invoices/QR while
        // reducing mobile canvas memory and rasterization work versus 3x.
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: 826,
        imageTimeout: 5000,
      });
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
      pdf.setProperties({
        title: `Plivex Invoice ${invoice.number || ""}`,
        subject: "Historical invoice copy",
        creator: "Plivex — Smart Invoicing & Business OS",
        author: "Plivex",
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const marginX = 7;
      const marginTop = 7;
      const marginBottom = 12;
      // Historical downloads also stay on one physical A4 page.
      const fitScale = Math.min((pageWidth - marginX * 2) / canvas.width, (pageHeight - marginTop - marginBottom) / canvas.height);
      const fittedWidth = canvas.width * fitScale;
      const fittedHeight = canvas.height * fitScale;
      const x = (pageWidth - fittedWidth) / 2;
      const y = marginTop + Math.max(0, (pageHeight - marginTop - marginBottom - fittedHeight) / 2);
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", x, y, fittedWidth, fittedHeight, undefined, "FAST");
      const pageCount = pdf.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        pdf.setPage(page);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7);
        pdf.setTextColor(120);
        pdf.text(`Page ${page} of ${pageCount}`, pageWidth - 8, pageHeight - 4, { align: "right" });
      }
      await downloadInvoicePdf(pdf.output("blob"), `Plivex_${String(invoice.number || "INV-000").replace(/[^a-zA-Z0-9]+/g, "-")}.pdf`, it.isDraft ? null : it.id, refreshAccessStatus);
      if (!hasOriginalSnapshot) {
        setReminderMessage("This older invoice did not contain a saved design snapshot, so it was rebuilt using Plivex Classic. New invoices will retain their exact original design.");
      }
    } catch (error) {
      setReminderMessage(error?.message || "Could not download this invoice.");
    } finally {
      root?.unmount();
      if (stage?.parentNode) stage.parentNode.removeChild(stage);
      setDownloadingId("");
    }
  };
  // Automatic recipient mapping — pulled from the saved invoice record or client database, never typed manually.
  if (APP_EDITION === "global") {
    return <GlobalInvoicesPanel account={user} invoke={invokeGlobalRecords} onRefresh={noGlobalRefresh} />;
  }

  const reminderEmail = (it) => {
    if (it.clientEmail) return it.clientEmail;
    const match = loadList(KEYS.clients).find((c) => (c.name || "").toLowerCase() === (it.clientName || "").toLowerCase());
    return match?.email || "";
  };

  return (
    <PageShell icon={History} title={filter === "reminders" ? "Reminder history" : "Invoice history"} subtitle={filter === "reminders" ? "Scheduled, sent and failed payment reminders across this workspace." : "Every invoice you’ve generated and saved to your workspace."} group="sell">
      <InvoiceNavigation />
      {reminderMessage && <div role="status" aria-live="polite" className="mb-3 rounded-lg border bg-card px-3 py-2 text-xs text-foreground">{reminderMessage}</div>}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Invoice and reminder filters">
        {[["all","All invoices"],["drafts","Drafts"],["final","Final invoices"],["reminders","Reminder history"]].map(([value,label]) => <button key={value} role="tab" aria-selected={filter === value} onClick={() => setFilter(value)} className={`rounded-full border px-3 py-2 text-xs font-semibold ${filter === value ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-secondary"}`}>{label}{value === "drafts" ? ` (${items.filter((item) => item.isDraft).length})` : value === "final" ? ` (${items.filter((item) => !item.isDraft).length})` : value === "reminders" ? ` (${reminderHistory.length})` : ` (${items.length})`}</button>)}
      </div>
      {filter === "reminders" ? (
        historyError ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{historyError}</div> :
        historyLoading ? <p role="status" className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">Loading reminder history…</p> :
        reminderHistory.length === 0 ? <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No reminder events have been recorded for this workspace yet.</div> :
        <div className="space-y-2">{reminderHistory.map(event => <article key={event.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3"><div className="min-w-0"><p className="text-sm font-semibold">{event.invoice.number || "Invoice"} · {event.invoice.client_name || "Customer"}</p><p className="text-xs text-muted-foreground">{reminderStage[event.stage] || event.stage} · Scheduled {dateLabel(event.scheduled_for,user?.locale_code)} · {event.recipient_email || "No recipient"}</p>{event.failure_reason && <p className="mt-1 text-xs text-destructive">{event.failure_reason}</p>}</div><div className="text-right"><span className="rounded-full bg-secondary px-2 py-1 text-[10px] font-semibold">{reminderStatus[event.status] || event.status}</span><p className="mt-1 text-xs font-semibold">{money(event.invoice.total,event.invoice.currency || user?.currency_code)}</p>{event.sent_at && <p className="text-[10px] text-muted-foreground">Sent {dateLabel(event.sent_at,user?.locale_code)}</p>}</div></article>)}</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-10 text-center text-[13px] text-muted-foreground">No saved invoices yet. Generate and download an invoice from the desk to see it here.</div>
      ) : (
        visibleItems.length === 0 ? <div className="rounded-xl border border-dashed bg-card p-8 text-center text-[13px] text-muted-foreground">{filter === "drafts" ? "No invoice drafts yet. AI-prepared and saved drafts will appear here." : "No invoices in this filter."}</div> : <div className="space-y-3">
          {visibleItems.map((it) => (
            <div key={it.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><p className="font-mono-ui text-[10px] uppercase tracking-wider text-primary">{it.number || "INV-000"}</p><span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium">{it.itemCount || 0} items</span>{it.isDraft && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Draft · Not issued</span>}</div>
                <p className="mt-1 text-[14px] font-bold">{it.clientName || "Client"}</p>
                <p className="text-[11px] text-muted-foreground">{it.businessName || "—"} · {dateLabel(it.issueDate, user?.locale_code)}</p>
                {!it.isDraft && <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
                    <Switch checked={!!it.reminder?.enabled} disabled={!it.dueDate || !reminderEmail(it) || it.status === "Paid" || it.status === "Cancelled" || emailSavingId === it.id} onCheckedChange={async (v) => { setEmailSavingId(it.id); setReminderMessage(""); try { const result = await backend.functions.invoke("setInvoiceReminder", { id: it.id, enabled: v, language: it.reminder?.language || defaultReminderLanguage }); if (result?.data?.ok !== true) throw new Error(result?.data?.error || "Reminder settings were not saved."); updateItem(it.id, { reminder: { ...it.reminder, enabled: v, language: it.reminder?.language || "en" } }, false); setReminderMessage(v ? "Auto Reminder enabled and schedule saved." : "Auto Reminder disabled."); } catch (error) { setReminderMessage(error?.message || "Could not save reminder settings."); } finally { setEmailSavingId(""); } }} />
                    Auto Reminder
                  </label>
                  {it.reminder?.enabled && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        Automatic email schedule: 2 days before, due date, 3, 7 & 15 days after · {reminderEmail(it)}
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        Email language
                        <select aria-label="Reminder email language" className="rounded-md border bg-card px-2 py-1 text-[11px] text-foreground" value={it.reminder?.language || defaultReminderLanguage} onChange={async (event) => { const language = event.target.value; try { const result = await backend.functions.invoke("setInvoiceReminder", { id: it.id, enabled: true, language }); if (result?.data?.ok !== true) throw new Error(result?.data?.error || "Could not save language."); updateItem(it.id, { reminder: { ...it.reminder, enabled: true, language } }, false); } catch (error) { setReminderMessage(error?.message || "Could not save reminder language."); } }}>
                          <option value="en">English</option>
                          <option value="hi">हिन्दी</option>
                        </select>
                      </label>
                    </div>
                  )}
                  {!reminderEmail(it) && <button type="button" onClick={() => addCustomerEmail(it)} disabled={emailSavingId === it.id} className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 disabled:opacity-50">{emailSavingId === it.id ? "Saving email…" : "Add customer email"}</button>}
                  {!it.dueDate && <span className="text-[11px] text-amber-700">Add a due date to enable reminders</span>}
                </div>}
              </div>
              <div className="flex items-center gap-3">
                <p className="text-[16px] font-bold tracking-[-0.03em]">{money(it.total, it.currency || user?.currency_code)}</p>
                <button onClick={() => setView(it)} className="rounded-lg border p-2 hover:bg-secondary" aria-label="View invoice"><Eye className="h-4 w-4" /></button>
                <PdfActionButton action="download" onClick={() => downloadOldInvoice(it)} busy={downloadingId === it.id}
                  disabled={Boolean(downloadingId || pdfSharing.busyKey)} className="min-h-10 min-w-10 justify-center rounded-lg border px-2 text-primary hover:bg-secondary"
                  aria-label="Download old invoice PDF" title="Download PDF" />
                <PdfActionButton action="share" onClick={() => shareInvoicePdf(it)} busy={pdfSharing.busyKey === it.id}
                  disabled={Boolean(downloadingId || pdfSharing.busyKey)} className="min-h-10 min-w-10 justify-center rounded-lg border px-2 text-emerald-700 hover:bg-emerald-50"
                  aria-label="Share invoice PDF" title="Share PDF" />
                {it.status !== "Cancelled" && <button type="button" onClick={() => cancelInvoice(it.id)} className="rounded-lg border p-2 text-destructive hover:bg-destructive/10" aria-label="Cancel invoice" title="Mark invoice as cancelled"><Ban className="h-4 w-4" /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      <PdfShareDialog sharing={pdfSharing} />
      {view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setView(null)}>
          <div ref={viewDialogRef} role="dialog" aria-modal="true" aria-labelledby="invoice-view-dialog-title" tabIndex={-1} className="max-h-[min(88dvh,700px)] w-full max-w-[420px] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-5 text-card-foreground shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between"><div><p className="font-mono-ui text-[10px] uppercase tracking-wider text-primary">{view.number || "INV-000"}</p><h3 id="invoice-view-dialog-title" className="mt-1 text-lg font-bold">{view.clientName || "Client"}</h3></div><button onClick={() => setView(null)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">✕</button></div>
            {!view.isDraft && <Link className="text-sm text-violet-700 underline" to={"/workspace/contracts?source=invoice&id="+encodeURIComponent(view.id)}>Send for signature</Link>}
            <RecordTasks type="invoice" id={view.id} />
            {view.isDraft && view.invoiceSnapshot && <button onClick={() => editDraft(view)} className="mt-4 w-full rounded-lg bg-primary px-3 py-2.5 text-xs font-semibold text-primary-foreground">Edit draft</button>}
            <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
              <div><p className="text-muted-foreground">Business</p><p className="font-semibold">{view.businessName || "—"}</p></div>
              <div><p className="text-muted-foreground">Issue date</p><p className="font-semibold">{dateLabel(view.issueDate, user?.locale_code)}</p></div>
              <div><p className="text-muted-foreground">Items</p><p className="font-semibold">{view.itemCount || 0}</p></div>
              {(view.invoiceSnapshot?.globalTax?.countryCode ? view.invoiceSnapshot.globalTax.countryCode !== "IN" : !!view.currency && view.currency !== "INR") ? <>
                <div><p className="text-muted-foreground">Tax format</p><p className="font-semibold">{view.invoiceSnapshot?.globalTax?.countryCode || view.currency} · {view.invoiceSnapshot?.globalTaxCalculation?.status === "not_applicable" ? "No tax" : view.invoiceSnapshot?.globalTaxCalculation?.status?.replaceAll("_", " ") || "Tax details unavailable"}</p></div>
                <div><p className="text-muted-foreground">Tax amount</p><p className="font-semibold">{money(view.taxValue, view.currency || user?.currency_code)}</p></div>
              </> : <>
                <div><p className="text-muted-foreground">Tax mode</p><p className="font-semibold">{view.taxMode === "split" ? "CGST + SGST" : "IGST"} ({view.taxRate || 0}%)</p></div>
                <div><p className="text-muted-foreground">CGST</p><p className="font-semibold">{money(view.cgst, view.currency || user?.currency_code)}</p></div>
                <div><p className="text-muted-foreground">SGST</p><p className="font-semibold">{money(view.sgst, view.currency || user?.currency_code)}</p></div>
                <div><p className="text-muted-foreground">IGST</p><p className="font-semibold">{money(view.igst, view.currency || user?.currency_code)}</p></div>
              </>}
              <div><p className="text-muted-foreground">Total</p><p className="font-bold text-primary">{money(view.total, view.currency || user?.currency_code)}</p></div>
            </div>
            <section className="mt-5 border-t pt-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold">Payment reminder history</h4>
                <span className="text-[10px] text-muted-foreground">{view.reminder?.enabled ? "Automatic reminders ON" : "Reminders OFF"}</span>
              </div>
              {reminderMessage && <p className="mt-2 rounded-lg bg-secondary p-2 text-xs">{reminderMessage}</p>}
              {eventsLoading ? <p className="mt-3 text-xs text-muted-foreground">Loading reminder history…</p> : reminderEvents.length === 0 ? (
                <p className="mt-3 rounded-lg bg-secondary/60 p-3 text-xs text-muted-foreground">No reminder activity yet. Enable Auto Reminder to create a schedule.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {reminderEvents.map((event) => (
                    <div key={event.id} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">{reminderStage[event.stage] || event.stage}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{dateLabel(event.scheduled_for, user?.locale_code)}</p>
                        {event.failure_reason && <p className="mt-1 text-[11px] text-destructive">{event.failure_reason}</p>}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${event.status === "sent" ? "bg-emerald-100 text-emerald-700" : event.status === "failed" ? "bg-red-100 text-red-700" : "bg-secondary text-muted-foreground"}`}>{reminderStatus[event.status] || event.status}</span>
                        {["on_hold", "scheduled", "failed"].includes(event.status) && event.scheduled_for <= new Date().toISOString().slice(0, 10) && (
                          <button onClick={() => sendConfirmedReminder(event)} disabled={!!sendingEventId} className="rounded-md bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">
                            {sendingEventId === event.id ? "Sending…" : "Still unpaid · Send"}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </PageShell>
  );
}
