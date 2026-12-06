export const GLOBAL_ONLY_ASSISTANT_ACTIONS = Object.freeze([
  "create_global_branch",
  "create_global_client",
  "update_global_client",
  "set_global_member_permission",
  "create_global_expense",
  "create_global_product",
  "update_global_product",
  "create_global_invoice",
  "adjust_global_stock",
  "create_global_supplier",
  "invite_supplier",
  "invite_staff",
  "schedule_lead_follow_up",
  "decide_global_approval",
  "transfer_global_stock",
  "record_global_invoice_payment",
  "request_global_approval",
]);

export function isGlobalOnlyAssistantAction(type) {
  return GLOBAL_ONLY_ASSISTANT_ACTIONS.includes(String(type || ""));
}


// Main Workspace actions are deliberately enumerated separately from the
// India-workspace action surface. This is the confirmation endpoint's write gate.
export const MAIN_WORKSPACE_ASSISTANT_ACTIONS = Object.freeze([
  ...GLOBAL_ONLY_ASSISTANT_ACTIONS,
  "create_task",
  "create_warehouse",
  "create_purchase_order",
  "receive_purchase_order",
]);

export function isMainWorkspaceAssistantAction(type) {
  return MAIN_WORKSPACE_ASSISTANT_ACTIONS.includes(String(type || ""));
}
