// list-invoices returns at most 1,000 rows. Re-read a full page using
// the signed-in workspace's RLS client and a stable order before reporting.
export async function completeTaxInvoices(initial, db, workspaceId) {
  const incomplete = "Could not load all workspace invoices. Refresh and try again.";
  if (!workspaceId || !Array.isArray(initial)) throw new Error(incomplete);
  if (initial.length < 1000) return initial;
  const rows = [];
  const seen = new Set();
  let total;
  do {
    const { data, count, error } = await db.from("invoices")
      .select("id,number,client_name,issue_date,created_at,currency,status,is_draft,subtotal,total,cgst,sgst,igst,tax_rate,invoice_snapshot,invoice_items(gst_rate)", { count: "exact" })
      .eq("workspace_id", workspaceId).order("id").range(rows.length, rows.length + 499);
    if (error || !Array.isArray(data) || !data.length || !Number.isInteger(count) ||
        count < initial.length || (total !== undefined && total !== count) ||
        rows.length + data.length > count) throw new Error(incomplete);
    total = count;
    for (const row of data) {
      if (!row.id || seen.has(row.id)) throw new Error(incomplete);
      seen.add(row.id);
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}
