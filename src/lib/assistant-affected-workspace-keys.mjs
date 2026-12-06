const ACTION_WORKSPACE_KEYS = Object.freeze({
  create_task: "tasks",
  create_invoice: "history",
  create_global_invoice: "history",
  set_invoice_reminders: "history",
  record_global_invoice_payment: "history",
  create_expense: "expenses",
  create_global_expense: "expenses",
  create_stock: "stock",
  create_global_product: "stock",
  update_global_product: "stock",
  adjust_global_stock: "stock",
  transfer_global_stock: "stock",
  create_purchase_order: "stock",
  create_warehouse: "stock",
  receive_purchase_order: "stock",
  create_client: "clients",
  create_global_client: "clients",
  update_global_client: "clients",
  create_global_supplier: "suppliers",
  invite_supplier: "suppliers",
  create_global_branch: "branches",
  set_global_member_permission: "members",
  invite_staff: "members",
  request_global_approval: "approvals",
  decide_global_approval: "approvals",
  create_lead: "leads",
  schedule_lead_follow_up: "leads",
  create_quotation: "quotations",
});

export function getAffectedWorkspaceKeys(actions) {
  if (!Array.isArray(actions)) return [];
  return [...new Set(actions
    .map((action) => ACTION_WORKSPACE_KEYS[action?.type])
    .filter(Boolean))];
}
