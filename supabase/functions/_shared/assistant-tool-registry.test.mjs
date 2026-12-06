import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUSINESS_MODULE_CATALOG, ASSISTANT_WRITE_TOOLS, normalizeAssistantActionBatch, describeToolAvailability } from "./assistant-tool-registry.mjs";

const validator = (action) => action && ASSISTANT_WRITE_TOOLS[action.type] && action.payload
  ? { type: action.type, payload: action.payload }
  : null;

test("allows only the explicitly implemented confirmation actions", () => {
  assert.deepEqual(Object.keys(ASSISTANT_WRITE_TOOLS).sort(), [
    "adjust_global_stock", "create_client", "create_expense", "create_global_branch", "create_global_client", "create_global_expense", "create_global_invoice", "create_global_product", "create_global_supplier", "create_invoice", "create_lead", "create_purchase_order", "create_quotation", "create_stock", "create_task", "create_warehouse", "decide_global_approval", "invite_staff", "invite_supplier", "receive_purchase_order", "record_global_invoice_payment", "request_global_approval", "schedule_lead_follow_up", "set_global_member_permission", "set_invoice_reminders", "transfer_global_stock", "update_global_client", "update_global_product"
  ]);
});

test("deduplicates equivalent actions independent of object key order", () => {
  const result = normalizeAssistantActionBatch([
    { type: "create_client", payload: { name: "A", phone: "1" } },
    { payload: { phone: "1", name: "A" }, type: "create_client" },
  ], validator);
  assert.equal(result.error, null);
  assert.equal(result.actions.length, 1);
});

test("rejects unsupported tools and rejects the entire batch", () => {
  const result = normalizeAssistantActionBatch([
    { type: "create_client", payload: { name: "A" } },
    { type: "create_supplier", payload: { name: "Main" } },
  ], validator);
  assert.equal(result.error, "UNSUPPORTED_OR_INVALID_ACTION");
  assert.deepEqual(result.actions, []);
});

test("rejects more than ten actions", () => {
  const result = normalizeAssistantActionBatch(Array.from({ length: 11 }, () => ({
    type: "create_client", payload: { name: "A" }
  })), validator);
  assert.equal(result.error, "TOO_MANY_ACTIONS");
});

test("catalog distinguishes implemented actions from planned modules", () => {
  assert.deepEqual(BUSINESS_MODULE_CATALOG.warehouses.writeTools, ["create_warehouse"]);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.global_clients.writeTools, ["create_global_client", "update_global_client"]);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.suppliers.writeTools, ["create_global_supplier", "invite_supplier"]);
  assert.equal(BUSINESS_MODULE_CATALOG.suppliers.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.staff.writeTools, ["invite_staff"]);
  assert.equal(BUSINESS_MODULE_CATALOG.staff.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.automation.writeTools, ["schedule_lead_follow_up"]);
  assert.equal(BUSINESS_MODULE_CATALOG.automation.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.stock_transfers.writeTools, ["transfer_global_stock"]);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.branches.writeTools, ["create_global_branch"]);
  assert.equal(BUSINESS_MODULE_CATALOG.branches.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.member_permissions.writeTools, ["set_global_member_permission"]);
  assert.equal(BUSINESS_MODULE_CATALOG.member_permissions.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.approvals.writeTools, ["request_global_approval", "decide_global_approval"]);
  assert.equal(BUSINESS_MODULE_CATALOG.approvals.planned, false);
  assert.equal(BUSINESS_MODULE_CATALOG.stock_transfers.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.global_expenses.writeTools, ["create_global_expense"]);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.global_products.writeTools, ["create_global_product", "update_global_product"]);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.invoices.writeTools, ["create_invoice", "create_global_invoice", "set_invoice_reminders"]);
  assert.equal(BUSINESS_MODULE_CATALOG.global_clients.planned, undefined);
  assert.equal(BUSINESS_MODULE_CATALOG.warehouses.planned, false);
  assert.equal(BUSINESS_MODULE_CATALOG.inventory.writeTools.includes("create_stock"), true);
  assert.equal(BUSINESS_MODULE_CATALOG.inventory.writeTools.includes("adjust_global_stock"), true);
  assert.equal(describeToolAvailability().length, Object.keys(BUSINESS_MODULE_CATALOG).length);
});

test("catalog marks the idempotent purchasing and warehouse executors as implemented", () => {
  assert.equal(BUSINESS_MODULE_CATALOG.warehouses.readContext, true);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.warehouses.writeTools, ["create_warehouse"]);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.purchase_orders.writeTools, ["create_purchase_order"]);
  assert.equal(BUSINESS_MODULE_CATALOG.purchase_orders.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.purchase_receipts.writeTools, ["receive_purchase_order"]);
  assert.equal(BUSINESS_MODULE_CATALOG.purchase_receipts.planned, false);
  assert.deepEqual(BUSINESS_MODULE_CATALOG.payments.writeTools, ["record_global_invoice_payment"]);
  assert.equal(BUSINESS_MODULE_CATALOG.payments.planned, false);
});

test("supplier action is explicitly allow-listed and unrelated supplier writes remain unavailable", () => {
  const allowed = normalizeAssistantActionBatch([
    { type: "create_global_supplier", payload: { name: "Acme" } },
  ], validator);
  assert.equal(allowed.error, null);
  assert.equal(allowed.actions.length, 1);
  const denied = normalizeAssistantActionBatch([
    { type: "pay_supplier", payload: { name: "Acme", amount: 100 } },
  ], validator);
  assert.equal(denied.error, "UNSUPPORTED_OR_INVALID_ACTION");
});

test("stock transfer is an allow-listed confirmed action, not a direct write", () => {
  const allowed = normalizeAssistantActionBatch([
    { type: "transfer_global_stock", payload: { from_warehouse_id: "a", to_warehouse_id: "b", items: [] } },
  ], validator);
  assert.equal(allowed.error, null);
});


test("every registered write has a confirmation contract and appears in exactly one module catalog", () => {
  const catalogOccurrences = new Map();
  for (const [moduleName, config] of Object.entries(BUSINESS_MODULE_CATALOG)) {
    assert.ok(Array.isArray(config.writeTools), moduleName + " must declare writeTools");
    for (const action of config.writeTools) {
      assert.ok(ASSISTANT_WRITE_TOOLS[action], moduleName + " references unregistered action " + action);
      catalogOccurrences.set(action, (catalogOccurrences.get(action) || 0) + 1);
    }
  }

  for (const [action, definition] of Object.entries(ASSISTANT_WRITE_TOOLS)) {
    assert.equal(definition.approval, "user_confirmation", action + " must require explicit user confirmation");
    assert.ok(typeof definition.module === "string" && definition.module.length > 0, action + " must declare its module");
    assert.ok(Array.isArray(definition.required) && definition.required.length > 0, action + " must declare required fields");
    assert.ok(definition.required.every((field) => typeof field === "string" && field.length > 0), action + " has invalid required fields");
    assert.equal(catalogOccurrences.get(action), 1, action + " must appear in exactly one module catalog entry");
  }

  assert.equal(catalogOccurrences.size, Object.keys(ASSISTANT_WRITE_TOOLS).length);
});

test("catalog exposes no unimplemented write action even when a module is readable", () => {
  for (const [moduleName, config] of Object.entries(BUSINESS_MODULE_CATALOG)) {
    for (const action of config.writeTools) {
      assert.ok(ASSISTANT_WRITE_TOOLS[action], moduleName + " cannot expose " + action);
    }
  }
});


test("every registered Nova write action has a server confirmation executor in both source snapshots", () => {
  const entrypoints = [
    new URL("../assistant-confirm/index.ts", import.meta.url),
    new URL("../assistant-confirm/source/index.ts", import.meta.url),
  ];
  for (const entrypoint of entrypoints) {
    const source = readFileSync(entrypoint, "utf8");
    for (const action of Object.keys(ASSISTANT_WRITE_TOOLS)) {
      assert.ok(source.includes('"' + action + '"') || source.includes("'" + action + "'"), entrypoint.pathname + " missing executor for " + action);
    }
  }
});
