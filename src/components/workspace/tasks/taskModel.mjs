export const taskStatuses = Object.freeze({ todo: "To do", doing: "Doing", done: "Done" });

export function todayForWorkspace(country, clock = new Date()) {
  const zone = {
    IN: "Asia/Kolkata", US: "America/New_York", GB: "Europe/London", AE: "Asia/Dubai",
    CA: "America/Toronto", AU: "Australia/Sydney", SG: "Asia/Singapore",
  }[country] || "UTC";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(clock);
  const value = name => parts.find(part => part.type === name).value;
  return [value("year"), value("month"), value("day")].join("-");
}

export function overdueTasks(tasks, asOf) {
  return tasks.filter(task => task.status !== "done" && task.due_date && task.due_date < asOf);
}
