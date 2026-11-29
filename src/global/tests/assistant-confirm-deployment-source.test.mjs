import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../");
const functionDir = resolve(root, "supabase/functions/assistant-confirm");
const entrypoint = resolve(functionDir, "index.ts");
const sourceSnapshot = resolve(functionDir, "source/index.ts");
const configText = readFileSync(resolve(root, "supabase/config.toml"), "utf8");

test("deployed assistant-confirm entrypoint and JWT gateway setting are versioned", () => {
  assert.ok(existsSync(entrypoint));
  assert.ok(existsSync(sourceSnapshot));
  assert.equal(readFileSync(sourceSnapshot, "utf8").replaceAll("../../_shared/", "../_shared/"), readFileSync(entrypoint, "utf8"));
  assert.match(configText, /\[functions\.assistant-confirm\][\s\S]*?verify_jwt\s*=\s*true/);
});

test("all relative assistant-confirm imports resolve", () => {
  const source = readFileSync(entrypoint, "utf8");
  const imports = [...source.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g)].map((match) => match[1]);
  assert.ok(imports.length >= 8);
  for (const specifier of imports) assert.ok(existsSync(resolve(dirname(entrypoint), specifier)), specifier);
});

test("deployed assistant-confirm executes merged Main Workspace and CRM workflows", () => {
  const source = readFileSync(entrypoint, "utf8");
  for (const moduleName of [
    "assistant-global-supplier-validation.mjs",
    "assistant-supplier-invite-validation.mjs",
    "assistant-staff-invite-validation.mjs",
    "assistant-lead-follow-up-validation.mjs",
    "assistant-global-stock-transfer-validation.mjs",
    "assistant-global-stock-adjustment-validation.mjs",
    "assistant-global-branch-validation.mjs",
    "assistant-global-member-permission-validation.mjs",
    "assistant-global-approval-validation.mjs",
    "assistant-global-approval-decision-validation.mjs",
  ]) assert.ok(source.includes(moduleName), "Missing assistant module import: " + moduleName);
  for (const action of [
    "create_global_supplier",
    "invite_supplier",
    "invite_staff",
    "schedule_lead_follow_up",
    "adjust_global_stock",
    "transfer_global_stock",
    "create_global_branch",
    "set_global_member_permission",
    "request_global_approval",
    "decide_global_approval",
  ]) assert.ok(source.includes(action), "Missing preserved Nova action: " + action);
  assert.ok(source.includes("main_workspace_schedule_lead_follow_up_idempotent"));
});
