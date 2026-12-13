/**
 * Plivex AI tool registry.
 *
 * This registry is deliberately allow-listed. Model output is untrusted input:
 * it can propose only actions that the confirmation RPC currently implements.
 * Broader modules are catalogued for intent recognition, but are not exposed as
 * write tools until a server-side executor, permission rule and tests exist.
 */
export const ASSISTANT_WRITE_TOOLS = Object.freeze({
  create_task: { module: "tasks", approval: "user_confirmation", required: ["title"] },
  create_client: { module: "clients", approval: "user_confirmation", required: ["name"] },
  create_global_client: { module: "global_clients", approval: "user_confirmation", required: ["name"] },
  create_global_expense: { module: "global_expenses", approval: "user_confirmation", required: ["category", "amount", "currency_code"] },
  create_global_product: { module: "global_products", approval: "user_confirmation", required: ["name", "currency_code"] },
  create_expense: { module: "expenses", approval: "user_confirmation", required: ["amount"] },
  create_lead: { module: "leads", approval: "user_confirmation", required: ["name"] },
  create_stock: { module: "inventory", approval: "user_confirmation", required: ["name", "quantity", "price"] },
  create_quotation: { module: "quotations", approval: "user_confirmation", required: ["client_name", "total"] },
  create_invoice: { module: "invoices", approval: "user_confirmation", required: ["client_name", "items"] },
  receive_purchase_order: { module: "purchase_receipts", approval: "user_confirmation", required: ["purchase_order_id", "warehouse_id", "items"] },
  create_purchase_order: { module: "purchase_orders", approval: "user_confirmation", required: ["supplier_name", "items"] },
  create_warehouse: { module: "warehouses", approval: "user_confirmation", required: ["name"] },
  invite_supplier: { module: "suppliers", approval: "user_confirmation", required: ["supplier_name", "email"] },
  invite_staff: { module: "staff", approval: "user_confirmation", required: ["email", "role"] },
  create_branch: { module: "branches", approval: "user_confirmation", required: ["name", "branch_code"] },
  schedule_lead_follow_up: { module: "automation", approval: "user_confirmation", required: ["lead_id", "due_at", "body"] },
  stock_transfer: { module: "stock_transfers", approval: "user_confirmation", required: ["stock_id", "to_warehouse_id", "quantity"] },
  record_global_invoice_payment: { module: "payments", approval: "user_confirmation", required: ["invoice_id", "amount", "currency_code", "payment_date"] },
});

export const BUSINESS_MODULE_CATALOG = Object.freeze({
  business_review: { readContext: true, writeTools: [], readTools: ["preview_business_review","run_business_review"] },
  financial_intelligence: { readContext: true, writeTools: [], readTools: ["read_monthly_budget_report"] },
  automation_runs: { readContext: true, writeTools: [], readTools: ["summarize_automation_runs"] },
  imports: { readContext: true, writeTools: [], readTools: ["list_recent_imports"] },
  hr: { readContext: true, writeTools: [], readTools: ["summarize_leave","list_my_payslips"] },
  marketing: { readContext: true, writeTools: [], readTools: ["suggest_segment","draft_campaign","report_campaign_result"] },
  pipelines: { readContext: true, writeTools: [], readTools: ["which_deals_likely_to_close","suggest_next_action","summarize_pipeline"] },
  contracts: { readContext: true, writeTools: [], readTools: ["draft_contract_from_template", "summarize_contract", "flag_expiring"] },
  support: { readContext: true, writeTools: [], readTools: ["draft_reply", "summarize_ticket", "suggest_priority"] },
  tasks: { readContext: true, writeTools: ["create_task"], readTools: ["list_my_tasks", "summarize_overdue"] },
  clients: { readContext: true, writeTools: ["create_client"] },
  global_clients: { readContext: true, writeTools: ["create_global_client"] },
  global_expenses: { readContext: true, writeTools: ["create_global_expense"] },
  global_products: { readContext: true, writeTools: ["create_global_product"] },
  invoices: { readContext: true, writeTools: ["create_invoice"] },
  inventory: { readContext: true, writeTools: ["create_stock"], relatedTables: ["stock", "warehouses", "stock_movements", "inventory_batches", "stock_transfers", "stock_transfer_items"] },
  expenses: { readContext: true, writeTools: ["create_expense"] },
  quotations: { readContext: true, writeTools: ["create_quotation"] },
  leads: { readContext: true, writeTools: ["create_lead"] },
  services: { readContext: true, writeTools: [] },
  suppliers: { readContext: false, writeTools: ["invite_supplier"], planned: false },
  purchase_orders: { readContext: true, writeTools: ["create_purchase_order"], planned: false },
  purchase_receipts: { readContext: true, writeTools: ["receive_purchase_order"], planned: false },
  warehouses: { readContext: true, writeTools: ["create_warehouse"], planned: false },
  stock_transfers: { readContext: true, writeTools: ["stock_transfer"], planned: false },
  payments: { readContext: "summaries_only", writeTools: ["record_global_invoice_payment"], planned: false },
  staff: { readContext: false, writeTools: ["invite_staff"], planned: false },
  branches: { readContext: true, writeTools: ["create_branch"], planned: false },
  analytics: { readContext: "summaries_only", writeTools: [] },
  automation: { readContext: true, writeTools: ["schedule_lead_follow_up"], planned: false },
});

const stableJson = (value) => {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
};

/**
 * Validate and de-duplicate model-proposed actions before presenting a batch.
 * validateAction must be the server's strict per-action schema validator.
 */
export function normalizeAssistantActionBatch(rawActions, validateAction) {
  if (!Array.isArray(rawActions)) return { actions: [], error: "NOT_AN_ARRAY" };
  if (rawActions.length > 10) return { actions: [], error: "TOO_MANY_ACTIONS" };
  const unique = new Map();
  for (const raw of rawActions) {
    const validated = typeof validateAction === "function" ? validateAction(raw) : null;
    if (!validated || !ASSISTANT_WRITE_TOOLS[validated.type]) {
      return { actions: [], error: "UNSUPPORTED_OR_INVALID_ACTION" };
    }
    unique.set(stableJson(validated), validated);
  }
  return { actions: [...unique.values()], error: null };
}

export function describeToolAvailability() {
  return Object.entries(BUSINESS_MODULE_CATALOG).map(([module, config]) => ({
    module,
    readable: config.readContext === true || config.readContext === "summaries_only",
    writeTools: [...config.writeTools],
    planned: config.planned === true,
  }));
}
