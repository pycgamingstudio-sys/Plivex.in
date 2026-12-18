import WorkspaceEmailReadiness from "@/components/workspace/WorkspaceEmailReadiness";
import PageShell from "@/components/PageShell";
import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { BellRing, Send } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useRole } from "@/lib/roles";
import { formatMoney, isSupportedCurrency } from "@/lib/currency";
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
        .select("id,invoice_id,stage,scheduled_for,status,invoice:invoices!inner(id,number,client_name,client_email,total,currency,status,is_draft,reminder_enabled,reminder_hold)")
        .eq("status", "on_hold").lte("scheduled_for", today)
        .eq("invoice.reminder_enabled", true).eq("invoice.reminder_hold", false)
        .not("invoice.is_draft", "is", true).not("invoice.status", "in", "(Paid,Cancelled)")
        .order("scheduled_for", { ascending: true }).limit(8);
      if (!active) return;
      setReadError(Boolean(error));
      setReminderItems(error ? [] : (events || []).filter(({ invoice }) =>
        invoice?.reminder_enabled && !invoice.reminder_hold && !invoice.is_draft &&
        !["paid", "cancelled"].includes(String(invoice.status).toLowerCase())
      ).map(event => {
        const recipient = String(event.invoice.client_email || "").trim().toLowerCase();
        const canSend = recipient.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(recipient);
        const currency = event.invoice.currency || user?.currency_code;
        const amount = isSupportedCurrency(currency)
          ? formatMoney(Number(event.invoice.total || 0), currency, user?.locale_code)
          : [currency, event.invoice.total].filter(value => value != null).join(" ");
        return { ...event, recipient, canSend, amount };
      }));
      setReminderLoading(false);
    };
    loadReminders();
    const timer = window.setInterval(loadReminders, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [canConfirmReminders, reload, user?.workspace_id, user?.currency_code, user?.locale_code]);

  const confirmReminder = async (event) => {
    if (!event.canSend || reminderBusyId) return;
    if (!(await confirm(`Confirm that this customer has still NOT paid ${event.amount} for ${event.invoice.number}. Send a reminder to ${event.recipient} now?`, { title: "Confirm payment reminder?", confirmLabel: "Send reminder" }))) return;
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
            <Link to="/invoice-history?view=reminders" className="text-xs font-semibold text-[#123BB0]">View history</Link>
          </div>
          {reminderNotice && <p role={reminderNotice === "Reminder email sent." ? "status" : "alert"} className="plivex-review-feedback mt-3 px-3 py-2 text-xs">{reminderNotice}</p>}
          {reminderLoading && reminderItems.length === 0 ? <p role="status" aria-busy="true" className="plivex-review-feedback mt-3 px-3 py-2 text-xs">Checking reminders…</p> : reminderItems.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">No reminders are waiting for confirmation.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {reminderItems.map((event) => (
                <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div className="min-w-0 [overflow-wrap:anywhere]"><p className="text-xs font-bold text-slate-900">{event.invoice?.number || "Invoice"} · {event.invoice?.client_name || "Customer"}</p><p className="mt-0.5 text-[11px] text-slate-500">Due reminder · {event.scheduled_for} · {event.canSend ? event.recipient : "Add a valid customer email to this invoice before sending."}</p><p className="mt-0.5 text-xs font-semibold text-slate-700">{event.amount}</p></div>
                  <button onClick={() => confirmReminder(event)} disabled={!event.canSend || !!reminderBusyId} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg disabled:cursor-not-allowed bg-[#123BB0] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{reminderBusyId === event.id ? "Sending…" : <><Send className="h-3.5 w-3.5" /> Still unpaid · Send</>}</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

    {canConfirmReminders && <WorkspaceEmailReadiness />}
  </section></PageShell>;
}
