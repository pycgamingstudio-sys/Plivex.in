import PageShell from "@/components/PageShell";
import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { BellRing, Send } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useRole } from "@/lib/roles";
import { formatMoney } from "@/lib/currency";
import { supabase } from "@/api/backendClient";
import InvoiceNavigation from "./InvoiceNavigation";
import { ErrorState } from "../ui/workspace";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

export default function ReminderCentre({ compact = false }) {
  const { user } = useAuth();
  const { confirm } = useBrandedDialog();
  const { role, canAccessRoute, canAccessTab } = useRole();
  const [readError, setReadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [reminderItems, setReminderItems] = useState([]);
  const [reminderLoading, setReminderLoading] = useState(false);
  const [reminderBusyId, setReminderBusyId] = useState("");
  const [reminderNotice, setReminderNotice] = useState("");
  const canConfirmReminders = ["admin", "manager", "accountant"].includes(role);

  useEffect(() => {
    if (!canConfirmReminders) return undefined;
    let active = true;
    const loadReminders = async () => {
      setReminderLoading(true);
      const today = new Date().toISOString().slice(0, 10);
      const { data: events, error } = await supabase.from("invoice_reminder_events")
        .select("id,invoice_id,stage,scheduled_for,recipient_email,status")
        .eq("status", "on_hold").lte("scheduled_for", today)
        .order("scheduled_for", { ascending: true }).limit(8);
      if (!active) return;
      if (error || !events?.length) {
        setReadError(Boolean(error));
        setReminderItems([]);
        setReminderLoading(false);
        return;
      }
      const invoiceIds = [...new Set(events.map((event) => event.invoice_id))];
      const { data: invoices, error: invoicesError } = await supabase.from("invoices")
        .select("id,number,client_name,total,status,is_draft,reminder_enabled")
        .in("id", invoiceIds);
      if (!active) return;
      setReadError(Boolean(invoicesError));
      const byId = new Map((invoices || []).map((invoice) => [invoice.id, invoice]));
      setReminderItems(events.filter((event) => {
        const invoice = byId.get(event.invoice_id);
        return invoice && String(invoice.status).toLowerCase() !== "paid" &&
          String(invoice.status).toLowerCase() !== "cancelled" && !invoice.is_draft && invoice.reminder_enabled;
      }).map((event) => ({ ...event, invoice: byId.get(event.invoice_id) })));
      setReminderLoading(false);
    };
    loadReminders();
    const timer = window.setInterval(loadReminders, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [role, reload, user?.workspace_id]);

  const confirmReminder = async (event) => {
    if (!(await confirm("Confirm that this customer has still NOT paid? Plivex will send the reminder email now.", { title: "Confirm payment reminder?", confirmLabel: "Send reminder" }))) return;
    setReminderBusyId(event.id);
    setReminderNotice("");
    try {
      const { data, error } = await supabase.functions.invoke("confirm-payment-reminder", { body: { eventId: event.id } });
      if (error) throw error;
      if (!data?.emailSent) throw new Error(data?.error || "Reminder email was not sent.");
      setReminderItems((items) => items.filter((item) => item.id !== event.id));
      setReminderNotice("Reminder email sent.");
    } catch (error) {
      setReminderNotice(error?.message || "Could not send this reminder.");
    } finally {
      setReminderBusyId("");
    }
  };

  if (compact) return canConfirmReminders && !readError && reminderItems.length > 0 ?
    <Link className="block rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-950" to="/workspace/reminders">
      {reminderItems.length} pending reminders · Review before sending
    </Link> : null;
  if (!canAccessTab("sales")) return <Navigate to="/workspace/apps" replace />;
  return <PageShell title="Reminders" subtitle="Review payment reminders and open their invoice history or settings." icon={BellRing} group="sell"><section>
    <InvoiceNavigation />
    <nav aria-label="Reminder destinations" className="my-4 flex flex-wrap gap-4 text-sm font-semibold text-primary">
      {canAccessRoute("/invoice-history") && <Link to="/invoice-history?view=reminders">Reminder history by invoice</Link>}
      {canAccessRoute("/settings") && <Link to="/settings" state={{ moduleId: "email" }}>{user?.country_code === "IN" ? "Auto-reminder settings" : "Email integrations"}</Link>}
    </nav>
    {readError ? <ErrorState message="Could not load pending reminders." onRetry={() => setReload(value => value + 1)} /> :
      reminderLoading ? <p role="status">Checking reminders…</p> :
      !reminderItems.length && !reminderNotice && <p>{canConfirmReminders ? "No reminders awaiting confirmation." : "Open an invoice to review its reminder history."}</p>}
      {!readError && canConfirmReminders && (reminderItems.length > 0 || reminderNotice) && (
        <section className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Payment reminder centre">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><BellRing className="h-4 w-4" /></span>
              <div><h3 className="text-sm font-bold text-slate-900">Payment Reminder Centre</h3><p className="text-[11px] text-slate-500">Review unpaid invoices before sending an email.</p></div>
            </div>
            <Link to="/invoice-history?view=reminders" className="text-xs font-semibold text-[#123BB0]">View reminder history</Link>
          </div>
          {reminderNotice && <p role={reminderNotice === "Reminder email sent." ? "status" : "alert"} className="plivex-review-feedback mt-3 px-3 py-2 text-xs">{reminderNotice}</p>}
          {reminderLoading && reminderItems.length === 0 ? <p role="status" aria-busy="true" className="plivex-review-feedback mt-3 px-3 py-2 text-xs">Checking reminders…</p> : reminderItems.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">No reminders are waiting for confirmation.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {reminderItems.map((event) => (
                <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div className="min-w-0"><p className="text-xs font-bold text-slate-900">{event.invoice?.number || "Invoice"} · {event.invoice?.client_name || "Customer"}</p><p className="mt-0.5 text-[11px] text-slate-500">Due reminder · {event.scheduled_for} · {event.recipient_email}</p><p className="mt-0.5 text-xs font-semibold text-slate-700">{formatMoney(Number(event.invoice?.total || 0), event.invoice?.currency || user?.currency_code || "INR", user?.locale_code)}</p></div>
                  <button onClick={() => confirmReminder(event)} disabled={!!reminderBusyId} className="inline-flex items-center gap-1.5 rounded-lg bg-[#123BB0] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{reminderBusyId === event.id ? "Sending…" : <><Send className="h-3.5 w-3.5" /> Still unpaid · Send</>}</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

    {canConfirmReminders&&<WorkspaceEmailReadiness />}
  </section></PageShell>;
}
