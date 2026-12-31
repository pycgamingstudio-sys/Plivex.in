// Presentation choices can be changed without creating another sale.
const fields = ["business","client","items","number","issueDate","dueDate","currency",
  "taxMode","taxRate","globalTax","discountType","discount","notes","terms","upiId","shareUpiPayment"];

export function trackIssuedEdit(current,next) {
  if (!current.id || current.documentStatus !== "issued") return next;
  const changed = fields.some(k => current[k] !== next[k] &&
    JSON.stringify(current[k]) !== JSON.stringify(next[k]));
  return changed ? { ...next, issuedEdits: true } : next;
}

export function freshInvoiceCopy(invoice, requestId) {
  const draft = { ...invoice, number: "", globalDraftRequestId: requestId, documentStatus: "draft" };
  for (const key of ["id", "invoiceId", "issuedEdits", "documentType", "issue_request_key", "issue_idempotency_key"]) delete draft[key];
  if (draft.globalTax?.noTaxConfirmed) draft.globalTax = { ...draft.globalTax, noTaxConfirmed: false };
  return draft;
}
