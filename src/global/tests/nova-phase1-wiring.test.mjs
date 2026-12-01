import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Nova overview RPC is security-invoker and workspace-scoped", () => {
  const sql = read("../../../supabase/migrations/20261201071624_nova_phase1_overview_rpc.sql");
  assert.match(sql, /security invoker/i);
  assert.match(sql, /has_ws_role\(p_workspace_id/i);
  assert.match(sql, /workspace_id\s*=\s*p_workspace_id/i);
  assert.match(sql, /grant execute on function public\.get_nova_overview\(text\) to authenticated/i);
  assert.match(sql, /from anon/i);
});

test("assistant-chat emits structured blocks and suggestions from the verified context builder", () => {
  const entry = read("../../../supabase/functions/assistant-chat/index.ts");
  assert.match(entry, /buildNovaResponseBlocks\(\{ userText: String\(latestUserText\), liveContext, globalBusinessContext/);
  assert.match(entry, /blocks: novaUi\.blocks/);
  assert.match(entry, /suggestions: novaUi\.suggestions/);
});

test("Nova identity uses verified AuthContext fields and the workspace currency source", () => {
  const page = read("../../pages/NovaPage.jsx");
  const auth = read("../../api/auth-adapter.js");
  assert.match(auth, /full_name/);
  assert.match(auth, /country_code/);
  assert.match(auth, /currency_code/);
  assert.match(page, /user\?\.full_name/);
  assert.match(page, /user\?\.country_code/);
  assert.match(page, /workspace_settings/);
  assert.doesNotMatch(page, /user\?\.name\s*\|\|/);
});
