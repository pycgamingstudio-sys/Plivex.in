import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../assistant-chat/index.ts", import.meta.url), "utf8");
const confirm = readFileSync(new URL("../assistant-confirm/index.ts", import.meta.url), "utf8");
const registry = readFileSync(new URL("./assistant-tool-registry.mjs", import.meta.url), "utf8");
const guard = readFileSync(new URL("./assistant-workspace-action-guard.mjs", import.meta.url), "utf8");

test("Nova exposes only the explicitly supported Global client and product update actions", () => {
  for (const action of ["update_global_client", "update_global_product"]) {
    assert.ok(chat.includes('"' + action + '"'));
    assert.ok(registry.includes(action + ": {"));
    assert.ok(guard.includes('"' + action + '"'));
    assert.ok(confirm.includes('"' + action + '"'));
  }
  assert.match(chat, /values:\{type:"OBJECT",properties:/);
});

test("update confirmation uses Global record update service and re-reads the record", () => {
  assert.match(confirm, /action: "update", table, workspace_id: workspaceId, id: recordId, values/);
  assert.match(confirm, /action: "list", table, workspace_id: workspaceId, limit: 100/);
  assert.match(confirm, /const verified = Boolean\(record && Object\.entries\(values\)/);
});

test("product price updates convert to workspace minor units and never change stock", () => {
  assert.match(confirm, /majorToMinorUnits\(values\.sale_price, currency\)/);
  assert.match(confirm, /majorToMinorUnits\(values\.purchase_cost, currency\)/);
  assert.match(chat, /Product updates may change catalog details or deactivate the product; they do not change stock quantities/);
});
