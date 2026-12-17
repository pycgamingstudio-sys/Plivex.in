export function normalizeClientValue(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function searchWorkspaceClients(clients, query, limit = 6) {
  const needle = normalizeClientValue(query);
  if (!needle || !Array.isArray(clients)) return [];
  return clients.filter((client) => [client?.name, client?.company, client?.email, client?.phone]
    .some((value) => normalizeClientValue(value).includes(needle))).slice(0, limit);
}

export function toInvoiceClient(client) {
  return { name: String(client?.name ?? ''), company: String(client?.company ?? ''),
    email: String(client?.email ?? ''), phone: String(client?.phone ?? ''),
    gstin: String(client?.gstin ?? ''), address: String(client?.address ?? '') };
}

const digits = (value) => String(value ?? '').replace(/\D/g, '');
export function findDuplicateClient(clients, candidate, excludeId = null) {
  const email = normalizeClientValue(candidate?.email);
  const phone = digits(candidate?.phone);
  const name = normalizeClientValue(candidate?.name);
  const company = normalizeClientValue(candidate?.company);
  return (Array.isArray(clients) ? clients : []).find((client) => {
    if (!client || (excludeId && client.id === excludeId)) return false;
    if (email && normalizeClientValue(client.email) === email) return true;
    if (phone.length >= 7 && digits(client.phone) === phone) return true;
    return Boolean(name && company && normalizeClientValue(client.name) === name && normalizeClientValue(client.company) === company);
  }) || null;
}

export function appendLeadTimeline(lead, event, now = new Date().toISOString()) {
  const history = Array.isArray(lead?.activityTimeline) ? lead.activityTimeline : [];
  return [...history, { at: now, ...event }].slice(-100);
}