import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../assistant-chat/index.ts", import.meta.url), "utf8");
const registry = readFileSync(new URL("./assistant-tool-registry.mjs", import.meta.url), "utf8");
const validator = readFileSync(new URL("./assistant-global-stock-adjustment-validation.mjs", import.meta.url), "utf8");
const confirmer = readFileSync(new URL("../assistant-confirm/index.ts", import.meta.url), "utf8");

test("Nova model schema exposes the already registered stock-adjustment action in both response shapes", () => {
  assert.equal((chat.match(/"adjust_global_stock"/g) || []).length >= 3, true);
  assert.match(chat, /adjust_global_stock[^\]]*\]/);
  assert.match(registry, /adjust_global_stock:\s*\{ module: "inventory", approval: "user_confirmation"/);
});

test("stock adjustment remains distinct from receipt and transfer and requires product, non-zero delta and reason", () => {
  assert.match(validator, /quantityDelta === 0/);
  assert.match(validator, /!notes/);
  assert.match(chat, /substitute for a goods receipt or transfer/);
  assert.match(confirmer, /type === "adjust_global_stock"/);
  assert.match(confirmer, /global-stock-movements/);
  assert.match(confirmer, /replayError/);
});
