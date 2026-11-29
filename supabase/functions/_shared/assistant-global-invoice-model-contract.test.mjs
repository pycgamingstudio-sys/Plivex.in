import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../assistant-chat/index.ts", import.meta.url), "utf8");
const confirm = readFileSync(new URL("../assistant-confirm/index.ts", import.meta.url), "utf8");
const registry = readFileSync(new URL("./assistant-tool-registry.mjs", import.meta.url), "utf8");
const endpoint = readFileSync(new URL("../global-invoices/index.ts", import.meta.url), "utf8");

test("Nova exposes Global invoice draft as an explicit Main Workspace write action", () => {
  assert.match(chat, /"create_global_invoice"/);
  assert.match(chat, /create_global_invoice action may prepare only a draft Main Workspace invoice/);
  assert.match(chat, /client_id:\{type:"STRING"\}/);
  assert.match(chat, /unit_price:\{type:"NUMBER"\}/);
  assert.doesNotMatch(chat, /tax_context:\s*\{\s*type:\s*"OBJECT"/);
  assert.match(registry, /create_global_invoice:\s*\{ module: "invoices", approval: "user_confirmation"/);
  assert.match(confirm, /"create_global_invoice"/);
  assert.match(confirm, /"record_global_invoice_payment"/);
});

test("confirmation routes only to the idempotent draft endpoint and verifies the saved invoice", () => {
  assert.match(confirm, /action: "create_draft"/);
  assert.match(confirm, /idempotency_key: idempotencyKey/);
  assert.match(confirm, /global-invoices/);
  assert.match(confirm, /global-business-records/);
  assert.match(confirm, /record\.status \|\| ""\)\.toLowerCase\(\) === "draft"/);
  assert.match(endpoint, /global_create_invoice_draft/);
  assert.match(endpoint, /idempotency_key/);
});

test("Nova cannot issue or send a Global invoice through this draft action", () => {
  const start = confirm.indexOf('if (actions.some((action: any) => action.type === "create_global_invoice"))');
  const end = confirm.indexOf('if (actions.some((action: any) => action.type === "create_global_product"))', start);
  const block = confirm.slice(start, end);
  assert.match(block, /action: "create_draft"/);
  assert.doesNotMatch(block, /create_final_tax|create_final_commercial|action: "issue"/);
  assert.match(block, /It has not been issued or sent/);
});
