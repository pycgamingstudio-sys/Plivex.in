import { stockEvidence } from "./nova-stock-evidence.mjs";
const clean = (value, max = 80) => String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;

function addSuggestion(list, label, prompt) {
  if (list.length < 4 && !list.some((item) => item.label === label)) list.push({ label, prompt });
}

const OPERATIONS_INSIGHTS = {
  expired_inventory: "Expired inventory batches",
  overdue_receivables: "Overdue invoices",
  low_stock: "Low-stock items",
  expiring_inventory: "Inventory batches expiring within 30 days",
  overdue_purchase_orders: "Overdue purchase orders",
};

/**
 * Build UI blocks only from the signed-in workspace's RLS-filtered live context.
 * Never accepts model-authored numbers or model-authored table rows.
 */
export function buildNovaResponseBlocks({ userText = "", operationsReview = false, liveContext = {}, globalBusinessContext = null, currencyCode = "INR" } = {}) {
  const query = String(userText).toLowerCase();
  const analytics = liveContext?.businessAnalytics;
  const records = liveContext?.records || {};
  const summaries = liveContext?.summaries || {};
  const unavailable = new Set(liveContext?.unavailableModules || []);
  const blocks = [];
  const suggestions = [];
  const globalAnalytics = globalBusinessContext?.business_analytics;
  if (globalAnalytics?.verified && globalAnalytics?.ok) {
    const sales = Array.isArray(globalBusinessContext.sales_analytics) ? globalBusinessContext.sales_analytics : [];
    const expenses = Array.isArray(globalAnalytics.expenses?.monthly) ? globalAnalytics.expenses.monthly : [];
    const receivables = Array.isArray(globalBusinessContext.receivables_analytics) ? globalBusinessContext.receivables_analytics : [];
    const evidence = stockEvidence(globalBusinessContext);
    if (operationsReview && Array.isArray(globalAnalytics.insights)) {
      const items = Object.entries(OPERATIONS_INSIGHTS).flatMap(([type, label]) => {
        const count = Number(globalAnalytics.insights.find((insight) => insight?.type === type)?.count);
        if (type === "low_stock" && evidence?.summary.lowRowsSeen) return [];
        return Number.isSafeInteger(count) && count > 0 ? [{ label, value: String(count), tone: "down" }] : [];
      });
      if (items.length) blocks.push({ type: "kpis", items });
    }
    if (operationsReview || /low\s*stock|reorder|kam\s*stock|स्टॉक\s*कम|कम\s*स्टॉक/i.test(query)) {
      const products = Array.isArray(globalBusinessContext.products) ? globalBusinessContext.products : [];
      const byId = new Map(products.map((item) => [String(item.id), item]));
      const low = evidence?.low || [];
      const summary = evidence?.summary;
      const count = summary?.workspaceCount;
      const items = [{ label: count == null && low.length ? 'Low-stock rows in snapshot' : 'Low-stock items',
        value: count != null ? String(count) : low.length ? String(low.length) : 'Unavailable' }];
      if (summary?.visibleGap != null) items.push({ label: 'Shortfall in snapshot', value: String(summary.visibleGap) });
      blocks.push({ type: 'kpis', items });
      if (low.length) blocks.push({ type: 'table', title: 'Low-stock products', columns: ['Product','SKU','Qty','Reorder level'], rows: low.slice(0,50).map((row) => { const p = byId.get(String(row.product_id)) || {}; return [clean(p.name || row.product_id),clean(p.sku),String(finite(row.quantity)),String(finite(row.reorder_level))]; }) });
      addSuggestion(suggestions, 'Prepare purchase order', 'Low stock items ka purchase order prepare karo');
      addSuggestion(suggestions, 'Show all stock', 'Mere saare stock products dikhao');
    }
    if (/pending|outstanding|overdue|baki|बकाया/i.test(query)) {
      blocks.push({ type: 'table', title: 'Open receivables by currency', columns: ['Currency','Open invoices','Overdue invoices'], rows: receivables.map((row) => [clean(row.currency,5),String(finite(row.open_invoice_count)),String(finite(row.overdue_invoice_count))]) });
      addSuggestion(suggestions, 'Review overdue invoices', 'Overdue invoices ki list dikhao');
    }
    if (/sales|revenue|bikri|बिक्री|summary|overview/i.test(query) && sales.length) {
      const currencies = [...new Set(sales.map((row) => clean(row.currency,5)))];
      if (currencies.length === 1) blocks.push({ type: 'chart', kind: 'bar', title: 'Invoice sales by month (' + currencies[0] + ')', labels: sales.slice(-7).map((row) => clean(row.month,7)), values: sales.slice(-7).map((row) => finite(row.sales_minor) / 100) });
      else blocks.push({ type: 'table', title: 'Invoice sales by month and currency', columns: ['Month','Currency','Sales minor units','Invoices'], rows: sales.slice(-18).map((row) => [clean(row.month,7),clean(row.currency,5),(finite(row.sales_minor)/100).toLocaleString('en-IN'),String(finite(row.invoice_count))]) });
      addSuggestion(suggestions, 'Pending invoices', 'Pending invoices kitne hain?');
      addSuggestion(suggestions, 'Expense vs sales', 'Is mahine ka expense vs sales dikhao');
    }
    if (/expense|kharcha|खर्च/i.test(query) && expenses.length) blocks.push({ type: 'table', title: 'Recorded expenses by month and currency', columns: ['Month','Currency','Expenses','Records'], rows: expenses.slice(-18).map((row) => [clean(row.month,7),clean(row.currency,5),(finite(row.expenses_minor)/100).toLocaleString('en-IN'),String(finite(row.expense_count))]) });
    return { blocks: blocks.slice(0,4), suggestions: suggestions.slice(0,4) };
  }
  if (!analytics || !liveContext?.records) return { blocks, suggestions };

  const wantsLowStock = /low\s*stock|reorder|kam\s*stock|stock\s*kam|स्टॉक\s*कम|कम\s*स्टॉक/i.test(query);
  const wantsPending = /pending\s*invoice|outstanding\s*invoice|unpaid\s*invoice|overdue\s*invoice|baki\s*invoice|बकाया\s*इनवॉइस/i.test(query);
  const wantsSales = /sales|revenue|bikri|बिक्री|invoice\s*summary|sales\s*summary/i.test(query);
  const wantsExpenses = /expense|kharcha|खर्च/i.test(query);
  const wantsOverview = /business\s*summary|overview|performance|dashboard|summary|स्थिति|रिपोर्ट/i.test(query);

  if (wantsLowStock && !unavailable.has("stock")) {
    const items = Array.isArray(analytics?.inventory?.lowStockItems) ? analytics.inventory.lowStockItems.slice(0, 50) : [];
    const count = finite(analytics?.inventory?.lowStockCount);
    blocks.push({ type: "kpis", items: [{ label: "Low-stock items", value: String(count), tone: count ? "down" : "up" }] });
    if (items.length) {
      blocks.push({
        type: "table",
        title: count > items.length ? `Low-stock products (showing ${items.length} of ${count})` : "Low-stock products",
        columns: ["Product", "SKU", "Qty", "Reorder level", "Unit"],
        rows: items.map((item) => [clean(item.name), clean(item.sku), String(finite(item.quantity)), String(finite(item.threshold)), clean(item.unit, 24)]),
      });
      addSuggestion(suggestions, "Prepare purchase order", "Low stock items ka purchase order prepare karo");
    } else {
      blocks.push({ type: "table", title: "Low-stock products", columns: ["Product", "Qty", "Reorder level"], rows: [["No low-stock products found", "—", "—"]] });
    }
    addSuggestion(suggestions, "Show all stock", "Mere saare stock products dikhao");
    addSuggestion(suggestions, "Check stock movement", "Recent stock movement dikhao");
  }

  if (wantsPending && !unavailable.has("invoices")) {
    const invoices = (Array.isArray(records.invoices) ? records.invoices : []).filter((item) => {
      const status = String(item?.status || "").toLowerCase();
      return !item?.is_draft && !["paid", "cancelled", "void", "written_off"].includes(status);
    });
    const overdue = invoices.filter((item) => item?.due_date && String(item.due_date) < new Date().toISOString().slice(0, 10));
    blocks.push({ type: "kpis", items: [
      { label: "Open invoices", value: String(finite(analytics?.receivables?.openInvoiceCount)) },
      { label: "Overdue invoices", value: String(finite(analytics?.receivables?.overdueInvoiceCount)), tone: finite(analytics?.receivables?.overdueInvoiceCount) ? "down" : "up" },
    ] });
    blocks.push({ type: "table", title: "Recent open invoices (loaded records)", columns: ["Invoice", "Client", "Due date", "Amount", "Status"], rows: invoices.slice(0, 25).map((item) => [clean(item.number || item.id), clean(item.client_name), clean(item.due_date || "—"), `${clean(item.currency || currencyCode, 5)} ${finite(item.total).toLocaleString("en-IN")}`, clean(item.status, 24)]) });
    addSuggestion(suggestions, "Review overdue invoices", "Overdue invoices ki list aur details dikhao");
    addSuggestion(suggestions, "Payment follow-up", "Pending invoices ke liye customer follow-up draft karo");
  }

  if ((wantsSales || wantsOverview) && !unavailable.has("invoices")) {
    const monthly = Array.isArray(analytics?.sales?.monthlyInvoiceTotals) ? analytics.sales.monthlyInvoiceTotals : [];
    const invoiceSummary = summaries.invoices || {};
    if (monthly.length) {
      const currencies = [...new Set(monthly.map((item) => clean(item.currency, 5)))];
      if (currencies.length === 1) {
        blocks.push({ type: "chart", kind: "bar", title: `Invoice sales by month (${currencies[0]})`, labels: monthly.slice(-7).map((item) => clean(item.month, 7)), values: monthly.slice(-7).map((item) => finite(item.amount)) });
      } else {
        blocks.push({ type: "table", title: "Invoice sales by month and currency", columns: ["Month", "Currency", "Sales", "Invoices"], rows: monthly.slice(-18).map((item) => [clean(item.month, 7), clean(item.currency, 5), finite(item.amount).toLocaleString("en-IN"), String(finite(item.recordCount))]) });
      }
    } else {
      // Even when no valid monthly trend dates exist, give the chat a useful,
      // truthful structured answer from the same RLS-filtered invoice summary.
      const byCurrency = invoiceSummary.totalValueByCurrency && typeof invoiceSummary.totalValueByCurrency === "object"
        ? invoiceSummary.totalValueByCurrency : {};
      const currencies = Object.entries(byCurrency).filter(([currency, amount]) => currency !== "UNKNOWN" && Number.isFinite(Number(amount)));
      blocks.push({ type: "kpis", items: [
        { label: "Invoices loaded", value: String(finite(invoiceSummary.loadedRecords)) },
        { label: "Recorded invoices", value: String(finite(invoiceSummary.reportableCount)) },
        { label: "Paid invoices", value: String(finite(invoiceSummary.paidCount)) },
        { label: "Pending invoices", value: String(finite(invoiceSummary.pendingCount)) },
      ] });
      if (currencies.length) {
        blocks.push({ type: "table", title: "Invoiced value by currency (loaded records)", columns: ["Currency", "Invoiced value"], rows: currencies.map(([currency, amount]) => [clean(currency, 5), Number(amount).toLocaleString("en-IN")]) });
      } else {
        blocks.push({ type: "table", title: "Sales data availability", columns: ["Metric", "Value"], rows: [["Monthly trend", "No dated invoice records available"], ["Loaded invoices", String(finite(invoiceSummary.loadedRecords))]] });
      }
    }
    addSuggestion(suggestions, "Pending invoices", "Pending invoices kitne hain?");
    addSuggestion(suggestions, "Expense vs sales", "Is mahine ka expense vs sales dikhao");
  }

  if (wantsExpenses && !unavailable.has("expenses")) {
    const monthly = Array.isArray(analytics?.expenses?.monthlyRecordedExpenses) ? analytics.expenses.monthlyRecordedExpenses : [];
    if (monthly.length) {
      blocks.push({ type: "table", title: "Recorded expenses by month and currency", columns: ["Month", "Currency", "Expenses", "Records"], rows: monthly.slice(-18).map((item) => [clean(item.month, 7), clean(item.currency, 5), finite(item.amount).toLocaleString("en-IN"), String(finite(item.recordCount))]) });
    }
    addSuggestion(suggestions, "Recent expenses", "Recent expenses ki list dikhao");
    addSuggestion(suggestions, "Sales summary", "Aaj ki sales ka summary do");
  }

  if (wantsOverview) {
    const inv = summaries.invoices || {};
    const stock = summaries.stock || {};
    blocks.unshift({ type: "kpis", items: [
      { label: "Open invoices", value: String(finite(analytics?.receivables?.openInvoiceCount)) },
      { label: "Overdue invoices", value: String(finite(analytics?.receivables?.overdueInvoiceCount)), tone: finite(analytics?.receivables?.overdueInvoiceCount) ? "down" : "up" },
      { label: "Low-stock items", value: String(finite(stock.lowStockCount)), tone: finite(stock.lowStockCount) ? "down" : "up" },
      { label: "Loaded invoices", value: String(finite(inv.loadedRecords)) },
    ] });
  }

  return { blocks: blocks.slice(0, 4), suggestions: suggestions.slice(0, 4) };
}
