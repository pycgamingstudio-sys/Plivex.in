export function forecastMonth(row) {
  const date = String(row.month ?? row.month_start ?? "");
  return /^\d{4}-(0[1-9]|1[0-2])(?:$|[-T])/.test(date) ? date.slice(0,7) : "—";
}

// A saved alert is a previous scan, not a second live ledger.
export function reconcileAlert(item, data) {
  const invoice = item.type === "overdue_invoices";
  if (!invoice && item.type !== "low_stock") return item;
  if (!data.access?.[invoice ? "invoices" : "stock"]) return null;
  const current = invoice ? data.overdue_invoice_count : data.low_stock_count;
  if (current == null || item.count == null || Number(current) === Number(item.count)) {
    return { ...item, title: "Previous scan · " + item.title };
  }
  const label = invoice ? "Overdue invoices" : "Low stock";
  return {
    title: label + " · counts differ",
    severity: "medium",
    summary: "Live overview: " + current + ". Previous scan: " + item.count + ". Check the records before taking action.",
    recommendation: "Review current " + label.toLowerCase() + " records and explain any differences you can verify.",
  };
}
