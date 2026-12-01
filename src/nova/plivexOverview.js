import { supabase } from "@/api/backendClient";
const formatMoney = (value, currency) => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + Math.round(value); }
};
const major = (minor) => (Number(minor) || 0) / 100;

async function loadGlobalOverview(globalWorkspaceId) {
  if (!globalWorkspaceId) throw new Error("This Main Workspace is not linked to its Global analytics workspace.");
  // Main Workspace IDs are text keys; Global analytics requires the linked UUID from workspace_settings.
  const { data, error } = await supabase.rpc("global_workspace_nova_analytics", { p_workspace_id: globalWorkspaceId, p_months: 6 });
  if (error) throw new Error(error.message || "Could not load Global workspace analytics.");
  if (!data?.ok) throw new Error("Global workspace analytics could not verify this membership.");
  const currency = String(data.workspace_currency || "USD");
  const month = new Date().toISOString().slice(0, 7);
  const sales = Array.isArray(data.sales?.monthly) ? data.sales.monthly : [];
  const expenses = Array.isArray(data.expenses?.monthly) ? data.expenses.monthly : [];
  const currentSales = sales.filter((row) => String(row.month).slice(0, 7) === month);
  const currentExpenses = expenses.filter((row) => String(row.month).slice(0, 7) === month);
  const salesCurrencies = [...new Set(currentSales.map((row) => row.currency))];
  const expenseCurrencies = [...new Set(currentExpenses.map((row) => row.currency))];
  const receivables = Array.isArray(data.receivables) ? data.receivables : [];
  const openCount = receivables.reduce((sum, row) => sum + (Number(row.open_invoice_count) || 0), 0);
  const overdueCount = receivables.reduce((sum, row) => sum + (Number(row.overdue_invoice_count) || 0), 0);
  const lowCount = data.inventory?.low_stock_count;
  const salesValue = salesCurrencies.length === 1 ? formatMoney(currentSales.reduce((sum,row)=>sum+major(row.sales_minor),0),salesCurrencies[0]) : salesCurrencies.length ? "Multiple currencies" : formatMoney(0,currency);
  const expenseValue = expenseCurrencies.length === 1 ? formatMoney(currentExpenses.reduce((sum,row)=>sum+major(row.expenses_minor),0),expenseCurrencies[0]) : expenseCurrencies.length ? "Multiple currencies" : formatMoney(0,currency);
  const blocks = [{ type: "kpis", items: [
    { label: "Sales this month", value: salesValue, prompt: "Is mahine ki sales ka summary do" },
    { label: "Pending invoices", value: String(openCount), delta: overdueCount ? overdueCount + " overdue" : undefined, tone: overdueCount ? "down" : undefined, prompt: "Pending invoices dikhao" },
    { label: "Expenses this month", value: expenseValue, prompt: "Is mahine ka expense vs sales batao" },
    { label: "Low stock", value: lowCount === null || lowCount === undefined ? "Not configured" : String(lowCount), tone: Number(lowCount) ? "down" : undefined, prompt: "Low stock products dikhao" },
  ] }];
  const currencies = [...new Set(sales.map((row) => row.currency))];
  if (sales.length && currencies.length === 1) {
    blocks.push({ type: "chart", kind: "bar", title: "Invoice sales by month (" + currencies[0] + ")", labels: sales.slice(-7).map((row) => String(row.month).slice(0,7)), values: sales.slice(-7).map((row) => major(row.sales_minor)) });
  } else if (sales.length) {
    blocks.push({ type: "table", title: "Invoice sales by month and currency", columns: ["Month","Currency","Sales","Invoices"], rows: sales.slice(-18).map((row) => [String(row.month).slice(0,7),String(row.currency),formatMoney(major(row.sales_minor),row.currency),String(row.invoice_count)]) });
  }
  const insights = (Array.isArray(data.insights) ? data.insights : []).slice(0,3).map((item) => ({
    title: String(item.type || "Business insight").replaceAll("_"," "),
    summary: String(item.count ?? 0) + " verified records need review.",
    severity: item.severity || "medium",
    prompt: item.type === "low_stock" ? "Low stock products dikhao" : item.type === "overdue_receivables" ? "Overdue invoices dikhao" : "Business insights dikhao",
  }));
  if (insights.length) blocks.push({ type: "insights", items: insights });
  return withBriefing(blocks);
}


function withBriefing(blocks) {
  const plural = (count, one, many) => String(count) + " " + (count === 1 ? one : many);
  const kpis = blocks.find((block) => block.type === "kpis")?.items || [];
  const numberFor = (label) => {
    const item = kpis.find((entry) => entry.label === label);
    const value = String(item?.value ?? "").replace(/[^0-9.-]/g, "");
    return value ? Number(value) : null;
  };
  const points = [];
  const pending = numberFor("Pending invoices");
  const lowStock = numberFor("Low stock");
  if (pending > 0) points.push({ text: plural(pending, "invoice is", "invoices are") + " waiting for payment", severity: "normal", prompt: "Pending invoices dikhao" });
  if (lowStock > 0) points.push({ text: plural(lowStock, "item is", "items are") + " low on stock", severity: "normal", prompt: "Low stock products dikhao aur purchase order ka suggestion do" });
  const insights = blocks.find((block) => block.type === "insights")?.items || [];
  insights.filter((item) => item.severity === "high").slice(0, 2).forEach((item) => points.push({ text: item.title, severity: "high", prompt: item.prompt || ("Is baare mein batao: " + item.title) }));
  const headline = points.length ? points.length + (points.length === 1 ? " thing needs" : " things need") + " your attention today." : "Your business overview is up to date.";
  return [{ type: "briefing", headline, points }, ...blocks];
}

export async function loadPlivexOverview({ workspaceId, countryCode }) {
  if (!workspaceId) throw new Error("Your signed-in Main Workspace could not be verified.");
  const { data: settings, error: settingsError } = await supabase.from("workspace_settings")
    .select("country_code,currency_code,legacy_global_workspace_id")
    .eq("workspace_id", workspaceId).maybeSingle();
  if (settingsError) throw new Error(settingsError.message || "Could not verify Main Workspace settings.");
  const country = String(countryCode || settings?.country_code || "IN").trim().toUpperCase();
  if (country !== "IN") return loadGlobalOverview(settings?.legacy_global_workspace_id);
  // SECURITY INVOKER RPC checks workspace membership and each source table's RLS.
  // SQL aggregates the complete workspace dataset, avoiding browser-side row caps.
  // Totals use only the workspace base currency; foreign-currency rows are never mixed.
  const { data, error } = await supabase.rpc("get_nova_overview", { p_workspace_id: workspaceId });
  if (error) throw new Error(error.message || "Could not load the live workspace overview.");
  if (!data || typeof data !== "object") throw new Error("The workspace overview returned an invalid result.");
  const currency = String(data.currency_code || "INR");
  const access = data.access || {};
  const money = (value) => {
    if (value === null || value === undefined) return "Access restricted";
    return formatMoney(Number(value) || 0, currency);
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
  return withBriefing(blocks);
}
