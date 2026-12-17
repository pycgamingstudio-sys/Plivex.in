/** Validate a real ISO calendar date, not just its string shape. */
export function isIsoCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const normalize = (value) => String(value ?? "").trim().toLowerCase();
const phoneDigits = (value) => String(value ?? "").replace(/\\D/g, "");

export function findClientDuplicate(existingClients, candidate, excludeId = null) {
  const email = normalize(candidate?.email);
  const phone = phoneDigits(candidate?.phone);
  const name = normalize(candidate?.name);
  const company = normalize(candidate?.company);
  return (Array.isArray(existingClients) ? existingClients : []).find((client) => {
    if (!client || (excludeId && client.id === excludeId)) return false;
    if (email && normalize(client.email) === email) return true;
    if (phone.length >= 7 && phoneDigits(client.phone) === phone) return true;
    return Boolean(name && company && normalize(client.name) === name && normalize(client.company) === company);
  }) || null;
}
