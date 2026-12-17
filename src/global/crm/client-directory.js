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
export function toClientCsv(clients) {
  const columns = [
    ["Client name", "name"],
    ["Company", "company"],
    ["Email", "email"],
    ["Phone", "phone"],
    ["Tax registration", "gstin"],
    ["Address", "address"],
  ];
  const cell = (value) => {
    const raw = String(value ?? "");
    const safe = /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return [
    columns.map(([label]) => cell(label)).join(","),
    ...(Array.isArray(clients) ? clients : []).map((client) =>
      columns.map(([, key]) => cell(client?.[key])).join(",")
    ),
  ].join("\r\n");
}

export function filterAndSortClients(clients, query = "", filter = "all", sort = "recent") {
  const needle = normalizeClientValue(query);
  const filtered = (Array.isArray(clients) ? clients : []).filter((client) => {
    const haystack = [client?.name, client?.company, client?.email, client?.phone, client?.gstin, client?.address]
      .map(normalizeClientValue).join(" ");
    if (needle && !haystack.includes(needle)) return false;
    if (filter === "companies" && !normalizeClientValue(client?.company)) return false;
    if (filter === "individuals" && normalizeClientValue(client?.company)) return false;
    if (filter === "with-email" && !normalizeClientValue(client?.email)) return false;
    if (filter === "with-phone" && !digits(client?.phone)) return false;
    return true;
  });
  return filtered.sort((a, b) => {
    if (sort === "name-asc") return normalizeClientValue(a?.name).localeCompare(normalizeClientValue(b?.name));
    if (sort === "name-desc") return normalizeClientValue(b?.name).localeCompare(normalizeClientValue(a?.name));
    const dateA = Date.parse(a?.created_at || "");
    const dateB = Date.parse(b?.created_at || "");
    return (Number.isFinite(dateB) ? dateB : 0) - (Number.isFinite(dateA) ? dateA : 0);
  });
}
