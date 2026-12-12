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
  const salesValue = salesCurrencies.length === 1 ? formatMoney(currentSales.reduce((sum,row)=>sum+major(row.sales_minor),0),salesCurrencies[0]) : salesCurrencies.length ? "Multiple currencies" : sales.length ? "No sales this month" : "No invoice data yet";
  const expenseValue = expenseCurrencies.length === 1 ? formatMoney(currentExpenses.reduce((sum,row)=>sum+major(row.expenses_minor),0),expenseCurrencies[0]) : expenseCurrencies.length ? "Multiple currencies" : expenses.length ? "No expenses this month" : "No expense data yet";
  const blocks = [{ type: "kpis", items: [
    { label: "Sales this month", value: salesValue, prompt: "Is mahine ki sales ka summary do" },
    { label: "Pending invoices", value: String(openCount), delta: overdueCount ? overdueCount + " overdue" : undefined, tone: overdueCount ? "down" : undefined, prompt: "Pending invoices dikhao" },
    { label: "Expenses this month", value: expenseValue, prompt: "Is mahine ka expense vs sales batao" },
    { label: "Low stock", value: lowCount === null || lowCount === undefined ? "Not configured" : String(lowCount), tone: Number(lowCount) ? "down" : undefined, prompt: "Low stock products dikhao" },
  ] }];
  if (receivables.length) blocks.push({
    type: "table", title: "Collections at a glance · by currency",
    columns: ["Currency", "Open invoices", "Overdue invoices", "Outstanding", "Overdue amount"],
    rows: receivables.map((row) => [
      String(row.currency),
      String(row.open_invoice_count ?? 0),
      String(row.overdue_invoice_count ?? 0),
      formatMoney(major(row.outstanding_minor), row.currency),
      formatMoney(major(row.overdue_minor), row.currency),
    ]),
  });
  const currencies = [...new Set(sales.map((row) => row.currency))];
  if (sales.length && currencies.length === 1) {
    const monthKeys = Array.from({ length: 6 }, (_, index) => {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - 5 + index);
      return String(date.getFullYear()) + "-" + String(date.getMonth() + 1).padStart(2, "0");
    });
    const byMonth = new Map(sales.map((row) => [String(row.month).slice(0, 7), major(row.sales_minor)]));
    blocks.push({ type: "chart", kind: "bar", title: "Invoice sales · last 6 months (" + currencies[0] + ")", labels: monthKeys, values: monthKeys.map((month) => byMonth.get(month) ?? 0) });
  } else if (sales.length) {
    blocks.push({ type: "table", title: "Invoice sales · last 6 months by currency", columns: ["Month","Currency","Sales","Invoices"], rows: sales.slice(-18).map((row) => [String(row.month).slice(0,7),String(row.currency),formatMoney(major(row.sales_minor),row.currency),String(row.invoice_count)]) });
  }
  const forecast = Array.isArray(data.cashflow_forecast) ? data.cashflow_forecast : [];
  for (const currencyCode of [...new Set(forecast.map((row) => String(row.currency)))]) {
    const rows = forecast.filter((row) => String(row.currency) === currencyCode).slice(0, 6);
    const expenseSeriesAvailable = rows.length > 0 && rows.every((row) => row.projected_expenses_minor != null);
    if (rows.length) blocks.push({
      type: "chart", kind: "line", title: "Cashflow outlook · next 3 months (" + currencyCode + ")",
      labels: rows.map((row) => String(row.month).slice(0, 7)),
      values: rows.map((row) => major(row.expected_receivables_minor)),
      series: [
        { name: "Expected receipts", values: rows.map((row) => major(row.expected_receivables_minor)), color: "var(--nv-ok)" },
        ...(expenseSeriesAvailable ? [{ name: "Projected expenses", values: rows.map((row) => major(row.projected_expenses_minor)), color: "var(--nv-chart-start)" }] : []),
      ],
    });
  }
  if (forecast.length) blocks.push({
    type: "table", title: "Cashflow details · next 3 months (separate currencies)",
    columns: ["Month", "Currency", "Expected receipts", "Projected expenses", "Projected net"],
    rows: forecast.slice(0, 18).map((row) => [
      String(row.month).slice(0, 7), String(row.currency),
      formatMoney(major(row.expected_receivables_minor), row.currency),
      row.projected_expenses_minor == null ? "Not enough history" : formatMoney(major(row.projected_expenses_minor), row.currency),
      row.projected_net_minor == null ? "Not enough history" : formatMoney(major(row.projected_net_minor), row.currency),
    ]),
  });
  const profit = Array.isArray(data.gross_profit_estimate) ? data.gross_profit_estimate : [];
  if (profit.length) blocks.push({
    type: "table", title: "Gross-profit estimate · last 6 months of invoice cost snapshots",
    columns: ["Month", "Currency", "Revenue", "Cost of goods", "Gross profit", "Coverage"],
    rows: profit.slice(-12).map((row) => [
      String(row.month).slice(0, 7), String(row.currency),
      formatMoney(major(row.revenue_minor), row.currency),
      row.cost_of_goods_sold_minor == null ? "Incomplete" : formatMoney(major(row.cost_of_goods_sold_minor), row.currency),
      row.gross_profit_minor == null ? "Incomplete" : formatMoney(major(row.gross_profit_minor), row.currency),
      String(row.coverage_status || "unknown").replaceAll("_", " "),
    ]),
  });
  const insights = (Array.isArray(data.insights) ? data.insights : []).slice(0,3).map((item) => ({
    title: String(item.type || "Business insight").replaceAll("_"," "),
    summary: String(item.count ?? 0) + " records · " + String(item.severity || "medium") + " priority.",
    severity: item.severity || "medium",
    prompt: item.type === "low_stock" ? "Low stock products dikhao" : item.type === "overdue_receivables" ? "Overdue invoices dikhao" : "Business insights dikhao",
  }));
  if (Array.isArray(data.limitations) && data.limitations.length) insights.push({
    title: "Analytics coverage and limitations", summary: data.limitations.slice(0, 3).join(" "),
    severity: "low", prompt: "Business analytics ki data coverage aur limitations samjhao",
  });
  if (insights.length) blocks.push({ type: "insights", items: insights });
  blocks.push({ type: "actions", items: [
    { label: "Top customers", prompt: "Agar complete 6-month invoice dataset server se available hai tabhi top customers ko invoice totals aur outstanding amounts se rank karo. Agar dataset partial ya limited hai to ranking mat banao; limitation aur source clearly batao." },
    { label: "Top products", prompt: "Agar complete 6-month invoice line-item dataset server se available hai tabhi top invoiced products ko quantity aur sales se rank karo. Agar dataset partial ya limited hai to ranking mat banao; limitation aur source clearly batao." },
    { label: "Explain cashflow", prompt: "Cashflow forecast ki calculation aur limitations samjhao" },
  ] });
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
  const country = String(settings?.country_code || countryCode || "IN").trim().toUpperCase();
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
  // Optional RPCs enforce role permissions server-side. Forbidden results are omitted,
  // never represented as zero-value metrics.
  const [salesResult, cashflowResult, insightResult] = await Promise.all([
    access.invoices ? supabase.rpc("main_workspace_sales_analytics", { p_workspace_id: workspaceId }) : Promise.resolve({ data: null, error: null }),
    supabase.rpc("main_workspace_cashflow_forecast", { p_workspace_id: workspaceId }),
    supabase.rpc("main_workspace_list_business_insights", { p_workspace_id: workspaceId, p_limit: 8 }),
  ]);
  const salesRows = !salesResult.error && salesResult.data?.ok && Array.isArray(salesResult.data.sales) ? salesResult.data.sales : [];
  const cashflowRows = !cashflowResult.error && cashflowResult.data?.ok && Array.isArray(cashflowResult.data.forecast) ? cashflowResult.data.forecast : [];
  const persistedInsights = !insightResult.error && insightResult.data?.ok && Array.isArray(insightResult.data.insights) ? insightResult.data.insights : [];
  const blocks = [{ type: "kpis", items }];
  const daily = Array.isArray(data.daily_sales) ? data.daily_sales : [];
  if (access.invoices && daily.some((row) => Number(row.total) > 0)) {
    blocks.push({ type: "chart", kind: "bar", title: "Sales, last 7 days (" + currency + ")", labels: daily.map((row) => String(row.day).slice(5)), values: daily.map((row) => Number(row.total) || 0) });
  }
  const insights = [];
  if (access.invoices && Number(data.overdue_invoice_count) > 0) insights.push({ title: "Overdue invoices need attention", summary: String(data.overdue_invoice_count) + " open invoices have passed their due date.", severity: "high", prompt: "Overdue invoices dikhao" });
  if (access.stock && Number(data.low_stock_count) > 0) insights.push({ title: "Some products are at reorder level", summary: String(data.low_stock_count) + " products are at or below their configured reorder level.", severity: "medium", prompt: "Low stock products dikhao" });
  if (persistedInsights.length) blocks.push({ type: "insights", items: persistedInsights.slice(0, 6).map((item) => ({
    title: String(item.title || item.type || "Business insight"),
    summary: String(item.summary || item.recommendation || "Review this verified business signal.") +
      (item.count != null ? " · " + String(item.count) + " records" : ""),
    severity: item.severity || "medium",
    prompt: String(item.recommendation || item.title || "Business insight details dikhao"),
  })) });
  if (salesRows.length) {
    const currencies = [...new Set(salesRows.map((row) => String(row.currency || currency)))];
    if (currencies.length === 1) {
      const monthKeys = Array.from({ length: 6 }, (_, index) => {
        const date = new Date();
        date.setDate(1);
        date.setMonth(date.getMonth() - 5 + index);
        return String(date.getFullYear()) + "-" + String(date.getMonth() + 1).padStart(2, "0");
      });
      const byMonth = new Map(salesRows.map((row) => [String(row.month).slice(0, 7), Number(row.sales_total) || 0]));
      blocks.push({ type: "chart", kind: "bar", title: "Invoice sales · last 6 months (" + currencies[0] + ")", labels: monthKeys, values: monthKeys.map((month) => byMonth.get(month) ?? 0) });
    } else {
      blocks.push({ type: "table", title: "Monthly sales by currency", columns: ["Month", "Currency", "Sales", "Invoices"], rows: salesRows.slice(-18).map((row) => [String(row.month).slice(0, 7), String(row.currency), formatMoney(row.sales_total, row.currency || currency), String(row.invoice_count ?? 0)]) });
    }
  }
  for (const currencyCode of [...new Set(cashflowRows.map((row) => String(row.currency)))]) {
    const rows = cashflowRows.filter((row) => String(row.currency) === currencyCode).slice(0, 6);
    const expenseSeriesAvailable = rows.length > 0 && rows.every((row) => row.projected_expenses != null);
    if (rows.length) blocks.push({
      type: "chart", kind: "line", title: "Cashflow outlook · next 3 months (" + currencyCode + ")",
      labels: rows.map((row) => String(row.month_start).slice(0, 7)),
      values: rows.map((row) => Number(row.expected_receivables) || 0),
      series: [
        { name: "Expected receipts", values: rows.map((row) => Number(row.expected_receivables) || 0), color: "var(--nv-ok)" },
        ...(expenseSeriesAvailable ? [{ name: "Projected expenses", values: rows.map((row) => Number(row.projected_expenses) || 0), color: "var(--nv-chart-start)" }] : []),
      ],
    });
  }
  if (cashflowRows.length) blocks.push({
    type: "table", title: "Cashflow details · next 3 months",
    columns: ["Month", "Currency", "Expected receipts", "Projected expenses", "Projected net"],
    rows: cashflowRows.slice(0, 18).map((row) => [String(row.month_start).slice(0, 7), String(row.currency), formatMoney(row.expected_receivables, row.currency), formatMoney(row.projected_expenses, row.currency), formatMoney(row.projected_net, row.currency)]),
  });
  if (cashflowRows.length && cashflowResult.data?.method) insights.push({
    title: "Cashflow forecast assumptions", summary: String(cashflowResult.data.method),
    severity: "low", prompt: "Cashflow forecast ki calculation aur limitations samjhao",
  });
  if (insights.length) blocks.push({ type: "insights", items: insights });
  blocks.push({ type: "actions", items: [
    { label: "Top customers", prompt: "Agar complete 6-month invoice dataset server se available hai tabhi top customers ko invoice totals aur outstanding amounts se rank karo. Agar dataset partial ya limited hai to ranking mat banao; limitation aur source clearly batao." },
    { label: "Top products", prompt: "Agar complete 6-month invoice line-item dataset server se available hai tabhi top invoiced products ko quantity aur sales se rank karo. Agar dataset partial ya limited hai to ranking mat banao; limitation aur source clearly batao." },
    { label: "Explain cashflow", prompt: "Mera 3 month cashflow forecast detail mein samjhao" },
  ] });
  return withBriefing(blocks);
}
