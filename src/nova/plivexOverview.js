import { supabase } from "@/api/backendClient";
// WIRE-1: SECURITY INVOKER RPC enforces workspace membership and each source table's RLS.
// WIRE-2: SQL aggregates the full workspace dataset; browser-side 2,000-row truncation is avoided.
// WIRE-3: only the workspace base currency is totalled. Other currencies are never silently converted or mixed.
export async function loadPlivexOverview({ workspaceId }) {
  if (!workspaceId) throw new Error("Your signed-in Main Workspace could not be verified.");
  const { data, error } = await supabase.rpc("get_nova_overview", { p_workspace_id: workspaceId });
  if (error) throw new Error(error.message || "Could not load the live workspace overview.");
  if (!data || typeof data !== "object") throw new Error("The workspace overview returned an invalid result.");
  const currency = String(data.currency_code || "INR");
  const access = data.access || {};
  const money = (value) => {
    if (value === null || value === undefined) return "Access restricted";
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(value) || 0); }
    catch { return currency + " " + Math.round(Number(value) || 0); }
  };
  const items = [
    { label: "Sales this month", value: access.invoices ? money(data.sales_this_month) : "Access restricted", prompt: "Is mahine ki sales ka summary do" },
    { label: "Pending invoices", value: access.invoices ? String(data.pending_invoice_count ?? 0) : "Access restricted", delta: access.invoices && Number(data.overdue_invoice_count) ? String(data.overdue_invoice_count) + " overdue" : undefined, tone: Number(data.overdue_invoice_count) ? "down" : undefined, prompt: "Pending invoices dikhao" },
    { label: "Expenses this month", value: access.expenses ? money(data.expenses_this_month) : "Access restricted", prompt: "Is mahine ka expense vs sales batao" },
    { label: "Low stock", value: access.stock ? String(data.low_stock_count ?? 0) : "Access restricted", tone: Number(data.low_stock_count) ? "down" : undefined, prompt: "Low stock products dikhao" },
  ];
  const blocks = [{ type: "kpis", items }];
  const daily = Array.isArray(data.daily_sales) ? data.daily_sales : [];
  if (access.invoices && daily.some((row) => Number(row.total) > 0)) {
    blocks.push({ type: "chart", kind: "bar", title: "Sales, last 7 days (" + currency + ")", labels: daily.map((row) => String(row.day).slice(5)), values: daily.map((row) => Number(row.total) || 0) });
  }
  const insights = [];
  if (access.invoices && Number(data.overdue_invoice_count) > 0) insights.push({ title: "Overdue invoices need attention", summary: String(data.overdue_invoice_count) + " open invoices have passed their due date.", severity: "high", prompt: "Overdue invoices dikhao" });
  if (access.stock && Number(data.low_stock_count) > 0) insights.push({ title: "Some products are at reorder level", summary: String(data.low_stock_count) + " products are at or below their configured reorder level.", severity: "medium", prompt: "Low stock products dikhao" });
  if (insights.length) blocks.push({ type: "insights", items: insights });
  return blocks;
}
