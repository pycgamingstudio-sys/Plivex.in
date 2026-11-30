import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const chat = read("../../../supabase/functions/assistant-chat/index.ts");
const actionValidation = read("../../../supabase/functions/_shared/assistant-action-validation.mjs");
const confirm = read("../../../supabase/functions/assistant-confirm/index.ts");
const registry = read("../../../supabase/functions/_shared/assistant-tool-registry.mjs");
const guard = read("../../../supabase/functions/_shared/assistant-workspace-action-guard.mjs");
const movementFunction = read("../../../supabase/functions/global-stock-movements/index.ts");
const movementMigration = read("../../../supabase/migrations/202611150007_global_inventory_movement_rpc.sql");

test("Nova exposes stock adjustment only as a confirmed Main Workspace write", () => {
  assert.ok(registry.includes("adjust_global_stock"));
  assert.ok(guard.includes('"adjust_global_stock"'));
  assert.ok(actionValidation.includes("validateGlobalStockAdjustmentAction"));
  assert.ok(chat.includes("validateGlobalStockAdjustmentAgainstContext"));
  assert.ok(chat.includes('type === "adjust_global_stock"'));
  assert.ok(chat.includes("Nothing has been adjusted."));
});

test("confirmation delegates stock adjustment to the idempotent movement service twice and verifies the same movement", () => {
  assert.ok(confirm.includes('supabase.functions.invoke("global-stock-movements", { body: movementBody })'));
  assert.ok(confirm.includes('const { data: replay, error: replayError } = await supabase.functions.invoke("global-stock-movements", { body: movementBody })'));
  assert.ok(confirm.includes('movement_type: "adjustment"'));
  assert.ok(confirm.includes("idempotency_key: idempotencyKey"));
  assert.ok(confirm.includes("replay?.duplicate === true"));
  assert.ok(confirm.includes("replay?.movement_id === movement.movement_id"));
});

test("the existing Global stock movement service enforces role, product, balance and idempotency", () => {
  assert.ok(movementFunction.includes("global_record_stock_movement"));
  assert.ok(movementFunction.includes("movement_type"));
  assert.ok(movementFunction.includes("idempotency_key"));
  assert.ok(movementMigration.includes("hashtextextended(p_workspace_id::text || ':' || p_idempotency_key::text, 0)"));
  assert.ok(movementMigration.includes("v_role not in ('owner','admin','manager')"));
  assert.ok(movementMigration.includes("v_next < 0"));
  assert.ok(movementMigration.includes("idempotency_conflict"));
});
