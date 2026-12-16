import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../");
const functionDir = resolve(root, "supabase/functions/assistant-chat");
const entrypoint = resolve(functionDir, "index.ts");
const sourceSnapshot = resolve(functionDir, "source/index.ts");
const config = readFileSync(resolve(root, "supabase/config.toml"), "utf8");

test("deployed assistant-chat entrypoint is versioned in the repository", () => {
  assert.ok(existsSync(entrypoint), "Missing deployed assistant-chat/index.ts entrypoint");
  assert.ok(existsSync(sourceSnapshot), "Missing assistant-chat source parity snapshot");
  assert.match(config, /\[functions\.assistant-chat\][\s\S]*?verify_jwt\s*=\s*true/);
});

test("source snapshot matches the deployed assistant-chat entrypoint", () => {
  const deployed = readFileSync(entrypoint, "utf8");
  const snapshot = readFileSync(sourceSnapshot, "utf8").replaceAll("../../_shared/", "../_shared/");
  assert.equal(snapshot, deployed);
});

test("all relative imports from the deployed assistant-chat entrypoint resolve", () => {
  const source = readFileSync(entrypoint, "utf8");
  const imports = [...source.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g)].map((match) => match[1]);
  assert.ok(imports.length >= 10, "Expected the modular assistant-chat tool registry imports");
  for (const specifier of imports) {
    const resolved = resolve(dirname(entrypoint), specifier);
    assert.ok(existsSync(resolved), "Unresolved assistant-chat import: " + specifier);
  }
});

test("deployed assistant-chat retains merged Nova action modules", () => {
  const source = readFileSync(entrypoint, "utf8");
  const actionValidation = readFileSync(resolve(root, "supabase/functions/_shared/assistant-action-validation.mjs"), "utf8");
  for (const moduleName of [
    "assistant-action-validation.mjs",
    "assistant-model-router.mjs",
    "assistant-global-payment-validation.mjs",
    "assistant-global-client-validation.mjs",
    "assistant-global-supplier-validation.mjs",
    "assistant-supplier-invite-validation.mjs",
    "assistant-staff-invite-validation.mjs",
    "assistant-lead-follow-up-validation.mjs",
    "assistant-global-stock-transfer-validation.mjs",
    "assistant-global-branch-validation.mjs",
    "assistant-global-member-permission-validation.mjs",
    "assistant-global-approval-validation.mjs",
    "assistant-global-approval-decision-validation.mjs",
    "assistant-global-expense-validation.mjs",
    "assistant-global-product-validation.mjs",
    "assistant-global-stock-adjustment-validation.mjs",
    "assistant-expense-workspace-routing.mjs",
    "assistant-tool-registry.mjs",
    "assistant-intent-planner.mjs",
    "assistant-business-analytics.mjs",
    "assistant-context-query-plan.mjs",
    "assistant-request-policy.mjs",
    "assistant-goods-receipt-validation.mjs",
    "assistant-purchase-order-validation.mjs",
    "assistant-warehouse-validation.mjs",
  ]) assert.ok(source.includes(moduleName) || actionValidation.includes(moduleName), "Missing assistant module import: " + moduleName);
});

test("assistant-chat supports real SSE deltas and final action envelope", () => {
  const source = readFileSync(entrypoint, "utf8");
  assert.match(source, /accept[\s\S]{0,80}text\/event-stream/);
  assert.match(source, /onTextChunk:\s*onTextChunk\s*\?/);
  assert.match(source, /\(chunk\)\s*=>\s*send\("delta",\s*\{\s*text:\s*chunk\s*\}\)/);
  assert.match(source, /send\("complete",[\s\S]{0,300}_httpStatus:\s*response\.status/);
  assert.match(source, /streamHeaders\.set\("Content-Type",\s*"text\/event-stream/);
});

test("Nova request latency and TTFT metrics avoid business payload logging", () => {
  const source = readFileSync(entrypoint, "utf8");
  assert.match(source, /createAssistantRequestMetric/);
  assert.match(source, /ttftMs:\s*metricContext\.ttftMs/);
  assert.match(source, /requestClass:\s*metricContext\.requestClass/);
  assert.doesNotMatch(source, /console\.(?:info|log)\([^\n]*(?:prompt|workspace_id|invoice_number)/i);
});

test("deployed router and policy use the central adaptive streaming modules", () => {
  const deployedRouter = readFileSync(resolve(root, "supabase/functions/_shared/assistant-model-router.mjs"), "utf8");
  const deployedPolicy = readFileSync(resolve(root, "supabase/functions/_shared/assistant-request-policy.mjs"), "utf8");
  assert.match(deployedRouter, /streamGenerateContent\?alt=sse/);
  assert.match(deployedRouter, /onTextChunk/);
  assert.match(deployedRouter, /STREAM_INTERRUPTED/);
  assert.match(deployedPolicy, /requestClass/);
  assert.match(deployedPolicy, /multiStepTurn/);
});

test("deployed assistant-chat exposes staff, supplier and CRM follow-up workflows", () => {
  const source = readFileSync(entrypoint, "utf8");
  for (const action of ["invite_supplier", "invite_staff", "schedule_lead_follow_up", "adjust_global_stock"]) {
    assert.ok(source.includes(action), "Missing preserved Nova action: " + action);
  }
  assert.match(source, /ASSISTANT_WRITE_TOOLS/);
});


test("simple Nova turns prefer the fast Gemini fallback model and simplified JSON schema", () => {
  const source = readFileSync(entrypoint, "utf8");
  assert.match(source, /preferredGeminiModel:\s*"gemini-3\.5-flash-lite"/);
  assert.match(source, /simplifySchema:\s*requestPolicy\.requestClass\s*===\s*"simple"/);
  assert.match(source, /metricContext\.provider\s*=\s*routed\.provider/);
  assert.match(source, /metricContext\.model\s*=\s*routed\.model/);
});


test("assistant-chat keeps SSE connections alive and uses workspace settings for invoice country", () => {
  const source = readFileSync(entrypoint, "utf8");
  assert.ok(source.includes('encoder.encode(": keepalive\\n\\n")'), "SSE heartbeat must use valid comment line endings");
  assert.match(source, /streamHeartbeatTimer = setInterval/);
  assert.match(source, /liveContext\.summaries\?\.workspaceSettings/);
  assert.match(source, /profile\.currency_code \|\| countryCurrency\[workspaceCountryCode\]/);
  assert.doesNotMatch(source, /text\(profile\.country_code \|\| "IN", 2\)/);
});
