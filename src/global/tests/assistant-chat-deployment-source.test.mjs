import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../");
const functionDir = resolve(root, "supabase/functions/assistant-chat");
const entrypoint = resolve(functionDir, "source/index.ts");
const config = readFileSync(resolve(root, "supabase/config.toml"), "utf8");

test("deployed assistant-chat entrypoint is versioned in the repository", () => {
  assert.ok(existsSync(entrypoint), "Missing deployed source/index.ts snapshot");
  assert.match(config, /\[functions\.assistant-chat\][\s\S]*?verify_jwt\s*=\s*true/);
});

test("all relative imports from the deployed assistant-chat entrypoint resolve", () => {
  const source = readFileSync(entrypoint, "utf8");
  const imports = [...source.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g)].map((match) => match[1]);
  assert.ok(imports.length >= 10, "Expected the modular assistant-chat tool registry imports");
  for (const specifier of imports) {
    const resolved = resolve(dirname(entrypoint), specifier);
    assert.ok(existsSync(resolved), `Unresolved assistant-chat import: ${specifier}`);
  }
});

test("the deployed assistant-chat source retains all supported tool modules", () => {
  const source = readFileSync(entrypoint, "utf8");
  for (const moduleName of [
    "assistant-invoice-validation.mjs",
    "assistant-model-router.mjs",
    "assistant-global-payment-validation.mjs",
    "assistant-global-client-validation.mjs",
    "assistant-global-expense-validation.mjs",
    "assistant-global-product-validation.mjs",
    "assistant-tool-registry.mjs",
    "assistant-intent-planner.mjs",
    "assistant-business-analytics.mjs",
    "assistant-context-query-plan.mjs",
    "assistant-request-policy.mjs",
    "assistant-goods-receipt-validation.mjs",
    "assistant-purchase-order-validation.mjs",
    "assistant-warehouse-validation.mjs",
  ]) {
    assert.ok(source.includes(moduleName), `Missing assistant module import: ${moduleName}`);
  }
});

  assert.match(source, /\(chunk\)\s*=>\s*send\("delta",\s*\{\s*text:\s*chunk\s*\}\)/);
  const source = readFileSync(entrypoint, "utf8");
  assert.match(source, /accept[\s\S]{0,80}text\/event-stream/);
  assert.match(source, /onTextChunk:\s*onTextChunk\s*\?/);
  assert.match(source, /\(chunk\)\s*=>\s*send\("delta",\s*\{\s*text:\s*chunk\s*\}\)/);
  assert.match(source, /send\("complete",\s*data\)/);
  assert.match(source, /streamHeaders\.set\("Content-Type",\s*"text\/event-stream/);
});

test("Nova request latency and TTFT metrics avoid business payload logging", () => {
  const source = readFileSync(entrypoint, "utf8");
  assert.match(source, /createAssistantRequestMetric/);
  assert.match(source, /ttftMs:\s*metricContext\.ttftMs/);
  assert.match(source, /requestClass:\s*metricContext\.requestClass/);
  assert.doesNotMatch(source, /console\.(?:info|log)\([^\n]*(?:prompt|workspace_id|invoice_number)/i);
});

test("deployed router and policy mirrors contain the adaptive streaming implementations", () => {
  const deployedRouter = readFileSync(resolve(root, "supabase/functions/_shared/assistant-model-router.mjs"), "utf8");
  const deployedPolicy = readFileSync(resolve(root, "supabase/functions/_shared/assistant-request-policy.mjs"), "utf8");
  assert.match(deployedRouter, /streamGenerateContent\?alt=sse/);
  assert.match(deployedRouter, /onTextChunk/);
  assert.match(deployedRouter, /STREAM_INTERRUPTED/);
  assert.match(deployedPolicy, /requestClass/);
  assert.match(deployedPolicy, /multiStepTurn/);
});


test("deployed assistant-chat includes the merged supplier, transfer, branch, permission and approval actions", () => {
  const source = readFileSync(entrypoint, "utf8");
  for (const moduleName of [
    "assistant-global-supplier-validation.mjs",
    "assistant-global-stock-transfer-validation.mjs",
    "assistant-global-branch-validation.mjs",
    "assistant-global-member-permission-validation.mjs",
    "assistant-global-approval-validation.mjs",
    "assistant-global-approval-decision-validation.mjs",
    "assistant-expense-workspace-routing.mjs",
  ]) assert.ok(source.includes(moduleName), `Missing merged Nova runtime module: ${moduleName}`);
  for (const action of [
    "create_global_supplier",
    "transfer_global_stock",
    "create_global_branch",
    "set_global_member_permission",
    "request_global_approval",
    "decide_global_approval",
  ]) assert.ok(source.includes(action), `Missing deployed Nova action: ${action}`);
});
