export const pinLimit = 6
export const defaults = ["stock", "invoices", "crm", "expenses", "reports", "tasks"]

export function preferenceKey(userId, workspaceId) {
  if (!workspaceId || !userId) return null
  return "plivex:home:v1:" + encodeURIComponent(userId) + ":" + encodeURIComponent(workspaceId)
}

export function visiblePins(saved, items) {
  const ids = Array.isArray(saved) ? saved : defaults
  return [...new Set(ids)].map(id => items.find(item => item.id === id && (item.enabled || item.locked)))
    .filter(Boolean).slice(0, pinLimit)
}

export function togglePin(ids, id) {
  if (ids.includes(id)) return ids.filter(value => value !== id)
  return ids.length < pinLimit ? [...ids, id] : ids
}
