export function filterEmployees(employees, search = "", status = "all") {
  const query = String(search).trim().toLowerCase();
  return employees.filter((employee) => {
    const matchesStatus = status === "all" || employee.employment_status === status;
    const haystack = [
      employee.name,
      employee.employee_code,
      employee.job_title,
      employee.work_email,
      employee.department_name,
      employee.employment_type,
      employee.state_code,
    ].filter(Boolean).join(" ").toLowerCase();
    return matchesStatus && (!query || haystack.includes(query));
  });
}

export function documentExpiryState(expiresOn, today = new Date()) {
  if (!expiresOn) return "no-expiry";
  const expiry = new Date(`${expiresOn}T00:00:00`);
  if (Number.isNaN(expiry.getTime())) return "unknown";
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.ceil((expiry.getTime() - start.getTime()) / 86400000);
  if (days < 0) return "expired";
  if (days <= 30) return "expiring";
  return "current";
}

export function safeDocumentFilename(filename) {
  return String(filename || "document")
    .normalize("NFKC")
    .split(/[\\/]/)
    .pop()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .slice(0, 100) || "document";
}
