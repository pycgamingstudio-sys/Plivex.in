import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateGlobalBranchAction, validateGlobalBranchAgainstContext } from "../../../supabase/functions/_shared/assistant-global-branch-validation.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const registry = read("../../../supabase/functions/_shared/assistant-tool-registry.mjs");
const chat = read("../../../supabase/functions/assistant-chat/source/index.ts");
const confirm = read("../../../supabase/functions/assistant-confirm/source/index.ts");

const validAction = { type: "create_global_branch", payload: { name: "Delhi North", branch_code: "DEL-N", address: { city: "Delhi", country_code: "IN" } } };

test("Nova validates and normalizes Main Workspace branch details", () => {
  const result = validateGlobalBranchAction(validAction);
  assert.equal(result.payload.name, "Delhi North");
  assert.equal(result.payload.branch_code, "DEL-N");
  assert.equal(validateGlobalBranchAction({ ...validAction, payload: { ...validAction.payload, branch_code: "bad code" } }), null);
});

test("branch creation is allow-listed and checked against live workspace context", () => {
  const result = validateGlobalBranchAction(validAction);
  assert.equal(validateGlobalBranchAgainstContext(result, { branches: [] }).ok, true);
  assert.equal(validateGlobalBranchAgainstContext(result, { branches: [{ name: "Other", branch_code: "DEL-N" }] }).reason, "duplicate_code");
  assert.ok(registry.includes('create_global_branch: { module: "branches", approval: "user_confirmation"'));
  assert.match(chat, /validateGlobalBranchAction/);
  assert.match(chat, /type === "create_global_branch"/);
});

test("branch confirmation is idempotent, Main Workspace scoped and post-verified", () => {
  assert.match(confirm, /assistant_create_global_branch_idempotent/);
  assert.match(confirm, /p_workspace_id: workspaceId/);
  assert.ok(confirm.includes("branch.branchId"));
  assert.match(confirm, /verified/);
});
