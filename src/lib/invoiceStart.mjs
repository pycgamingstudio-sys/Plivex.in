const fields = ["name", "company", "email", "phone", "gstin", "address"];

export function clientIntent(record, user) {
  if (!user?.id || !user.workspace_id || !record?.name?.trim?.()) return null;
  const client = Object.fromEntries(fields.map(key => [key, String(record[key] ?? "").trim()]));
  return { client, owner: user.id, workspace: user.workspace_id };
}

export function verifiedClient(intent, user) {
  if (!user?.id || !user.workspace_id || intent?.owner !== user.id || intent.workspace !== user.workspace_id) return null;
  return clientIntent(intent.client, user)?.client ?? null;
}

export function hasDraftContent(draft) {
  const present = value => String(value ?? "").trim() !== "";
  return Boolean(draft.id || draft.quotationId ||
    [draft.number, draft.issueDate, draft.dueDate, draft.discount, draft.notes, draft.terms,
      ...fields.map(key => draft.client?.[key])].some(present) ||
    draft.items?.some(item => [item.description, item.quantity, item.rate].some(present)));
}
