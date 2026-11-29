import test from "node:test";
import assert from "node:assert/strict";
import { getAffectedWorkspaceKeys } from "../../lib/assistant-affected-workspace-keys.mjs";
import { ASSISTANT_WRITE_TOOLS } from "../../../supabase/functions/_shared/assistant-tool-registry.mjs";

test("Main Workspace invoice, client and product actions refresh their owning modules", () => {
  assert.deepEqual(getAffectedWorkspaceKeys([
    { type: "create_global_invoice" },
    { type: "set_invoice_reminders" },
    { type: "update_global_client" },
    { type: "update_global_product" },
  ]), ["history", "clients", "stock"]);
});

test("all supported Nova write actions map to a workspace refresh key", () => {
  const actions = [
    "create_invoice", "create_global_invoice", "set_invoice_reminders", "record_global_invoice_payment",
    "create_expense", "create_global_expense", "create_stock", "create_global_product", "update_global_product",
    "adjust_global_stock", "transfer_global_stock", "create_purchase_order", "create_warehouse", "receive_purchase_order",
    "create_client", "create_global_client", "update_global_client", "create_global_supplier", "invite_supplier",
    "create_global_branch", "set_global_member_permission", "invite_staff", "request_global_approval",
    "decide_global_approval", "create_lead", "schedule_lead_follow_up", "create_quotation",
  ];
  assert.equal(getAffectedWorkspaceKeys(actions.map((type) => ({ type })).concat([{ type: "unknown_future_action" }])).length, 10);
});

test("every server-allow-listed Nova write action has a client refresh target", () => {
  const actionTypes = Object.keys(ASSISTANT_WRITE_TOOLS);
  const mappedKeys = getAffectedWorkspaceKeys(actionTypes.map((type) => ({ type })));
  assert.ok(mappedKeys.length > 0);
  assert.deepEqual(
    actionTypes.filter((type) => !getAffectedWorkspaceKeys([{ type }]).length),
    [],
    "add a workspace refresh mapping whenever a confirmed write tool is added",
  );
});

test("refresh keys are deduplicated and unknown actions are ignored", () => {
  assert.deepEqual(getAffectedWorkspaceKeys([
    { type: "create_global_invoice" },
    { type: "record_global_invoice_payment" },
    { type: "unknown_future_action" },
  ]), ["history"]);
  assert.deepEqual(getAffectedWorkspaceKeys(null), []);
});
