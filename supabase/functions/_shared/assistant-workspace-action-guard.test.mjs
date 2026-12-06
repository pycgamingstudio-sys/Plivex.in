import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GLOBAL_ONLY_ASSISTANT_ACTIONS, isGlobalOnlyAssistantAction, MAIN_WORKSPACE_ASSISTANT_ACTIONS, isMainWorkspaceAssistantAction } from "./assistant-workspace-action-guard.mjs";
import { ASSISTANT_WRITE_TOOLS } from "./assistant-tool-registry.mjs";

test("classifies every Global-only write as Global-only", () => {
  assert.deepEqual([...GLOBAL_ONLY_ASSISTANT_ACTIONS].sort(), [
    "adjust_global_stock",
    "create_global_branch",
    "create_global_client",
    "create_global_expense",
    "create_global_invoice",
    "create_global_product",
    "create_global_supplier",
    "decide_global_approval",
    "invite_staff",
    "invite_supplier",
    "record_global_invoice_payment",
    "request_global_approval",
    "schedule_lead_follow_up",
    "set_global_member_permission",
    "transfer_global_stock",
    "update_global_client",
    "update_global_product",
  ]);
  for (const type of GLOBAL_ONLY_ASSISTANT_ACTIONS) {
    assert.equal(isGlobalOnlyAssistantAction(type), true, type);
  }
});

test("does not classify India workspace actions as Global-only", () => {
  for (const type of ["create_client", "create_expense", "create_stock", "create_invoice", "create_warehouse"]) {
    assert.equal(isGlobalOnlyAssistantAction(type), false, type);
  }
});

test("rejects unknown and empty action types as non-Global-only without throwing", () => {
  assert.equal(isGlobalOnlyAssistantAction("unknown_action"), false);
  assert.equal(isGlobalOnlyAssistantAction(null), false);
  assert.equal(isGlobalOnlyAssistantAction(undefined), false);
});


test("Main Workspace confirmation gate includes every supported Main Workspace write", () => {
  assert.deepEqual([...MAIN_WORKSPACE_ASSISTANT_ACTIONS].sort(), [
    "adjust_global_stock", "create_global_branch", "create_global_client", "create_global_expense",
    "create_global_invoice", "create_global_product", "create_global_supplier", "create_purchase_order",
    "create_task", "create_warehouse", "decide_global_approval", "invite_staff", "invite_supplier", "receive_purchase_order",
    "record_global_invoice_payment", "request_global_approval", "schedule_lead_follow_up",
    "set_global_member_permission", "transfer_global_stock", "update_global_client", "update_global_product",
  ]);
  for (const type of MAIN_WORKSPACE_ASSISTANT_ACTIONS) assert.equal(isMainWorkspaceAssistantAction(type), true, type);
});

test("Main Workspace gate never exposes an action missing from the server write registry", () => {
  assert.deepEqual(MAIN_WORKSPACE_ASSISTANT_ACTIONS.filter((type) => !ASSISTANT_WRITE_TOOLS[type]), []);
});


test("deployed and source confirmation entrypoints share the Main Workspace gate", () => {
  const entrypoints = [
    new URL("../assistant-confirm/index.ts", import.meta.url),
    new URL("../assistant-confirm/source/index.ts", import.meta.url),
  ];
  for (const entrypoint of entrypoints) {
    const source = readFileSync(entrypoint, "utf8");
    assert.match(source, /isMainWorkspaceAssistantAction\(action\?\.type\)/);
    assert.match(source, /isGlobalWorkspace && rawActions\.some/);
  }
});
