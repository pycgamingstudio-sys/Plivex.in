const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === value;
}

/** @param {any} action */
export function validateInvoiceReminderAction(action) {
  if (!action || action.type !== "set_invoice_reminders") return null;
  const payload = action.payload && typeof action.payload === "object" && !Array.isArray(action.payload) ? action.payload : {};
  const invoiceId = String(payload.invoice_id || "");
  if (!UUID.test(invoiceId) || typeof payload.enabled !== "boolean") return null;
  const language = payload.language === undefined ? "en" : String(payload.language);
  if (!["en","hi"].includes(language)) return null;
  return { type: "set_invoice_reminders", payload: { invoice_id: invoiceId, enabled: payload.enabled, language } };
}

/** @param {any} action @param {{ invoices?: Array<Record<string, unknown>> }} context */
export function validateInvoiceReminderAgainstContext(action, context = {}) {
  const validated = validateInvoiceReminderAction(action);
  if (!validated) return { ok: false, reason: "invalid_action" };
  if (!context || !Array.isArray(context.invoices)) return { ok: false, reason: "invoice_context_unavailable" };
  const invoice = context.invoices.find((item) => item?.id === validated.payload.invoice_id);
  if (!invoice) return { ok: false, reason: "invoice_not_found" };
  if (validated.payload.enabled) {
    const status = String(invoice.status || "").toLowerCase();
    if (invoice.is_draft === true || ["paid","cancelled"].includes(status)) return { ok: false, reason: "invoice_not_remindable" };
    if (!validDate(invoice.due_date)) return { ok: false, reason: "due_date_required" };
  }
  const number = String(invoice.number || invoice.invoice_number || invoice.id);
  return {
    ok: true,
    summary: (validated.payload.enabled ? "Enable" : "Disable") + " scheduled payment reminders for invoice " + number
      + ". This changes the reminder schedule only; it does not send an email immediately.",
  };
}
