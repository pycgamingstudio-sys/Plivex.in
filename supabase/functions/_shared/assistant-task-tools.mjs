export function taskIntent(message) {
  const text = String(message || "").trim();
  const draft = /^(?:create task|task banao)\s*:\s*(.+)$/i.exec(text);
  if (draft) {
    const title = draft[1].trim();
    return { tool: "create_task", title: title.length <= 160 ? title : null };
  }
  if (/^(?:(?:show|summarize|list) (?:my )?overdue tasks|mere overdue tasks)[.!?]?$/i.test(text)) {
    return { tool: "summarize_overdue" };
  }
  if (/^(?:(?:show|list) my tasks|mere tasks dikhao)[.!?]?$/i.test(text)) {
    return { tool: "list_my_tasks" };
  }
  return null;
}

export function validateTaskAction(action) {
  const payload = action?.payload;
  if (!payload || typeof payload.title !== "string" || Object.keys(payload).some(key => key !== "title")) return null;
  const title = payload.title.trim();
  if (!title || title.length > 160 || /[\r\n]/.test(title)) return null;
  return { type: "create_task", payload: { title } };
}

export function taskWorkspaceDate(code) {
  const zones = { IN:"Asia/Kolkata", US:"America/New_York", GB:"Europe/London", AE:"Asia/Dubai",
    CA:"America/Toronto", AU:"Australia/Sydney", SG:"Asia/Singapore" };
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zones[code] || "UTC",
    year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(new Date());
  return ["year","month","day"].map(key => parts.find(part => part.type === key).value).join("-");
}
