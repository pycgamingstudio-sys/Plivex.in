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

import { buildNovaResponseBlocks } from "../../../supabase/functions/_shared/assistant-nova-response-blocks.mjs";

test("sales summary always renders verified chat cards when monthly trend is empty", () => {
  const result = buildNovaResponseBlocks({
    userText: "Aaj ki sales ka summary do",
    liveContext: {
      businessAnalytics: { sales: { monthlyInvoiceTotals: [] } },
      unavailableModules: [],
      summaries: { invoices: {
        loadedRecords: 12, reportableCount: 10, paidCount: 7, pendingCount: 3,
        totalValueByCurrency: { INR: 125000 },
      } },
      records: { invoices: [] },
    },
  });
  assert.ok(result.blocks.some((block) => block.type === "kpis"));
  assert.ok(result.blocks.some((block) => block.type === "table"));
  const kpis = result.blocks.find((block) => block.type === "kpis" && block.items.some((item) => item.label === "Invoices loaded"));
  assert.ok(kpis, "sales KPI block should be present alongside any overview KPI block");
  assert.deepEqual(kpis.items.map((item) => item.value), ["12", "10", "7", "3"]);
  assert.deepEqual(kpis.items.map((item) => item.label), ["Invoices loaded", "Recorded invoices", "Paid invoices", "Pending invoices"]);
  assert.ok(result.suggestions.length > 0);
});

test("sales summary keeps currencies separate in chat tables", () => {
  const result = buildNovaResponseBlocks({
    userText: "sales summary",
    liveContext: {
      businessAnalytics: { sales: { monthlyInvoiceTotals: [] } },
      unavailableModules: [],
      summaries: { invoices: {
        loadedRecords: 2, reportableCount: 2, paidCount: 1, pendingCount: 1,
        totalValueByCurrency: { INR: 5000, USD: 100 },
      } },
      records: { invoices: [] },
    },
  });
  const table = result.blocks.find((block) => block.type === "table");
  assert.deepEqual(table.rows, [["INR", "5,000"], ["USD", "100"]]);
  assert.equal(result.blocks.some((block) => block.type === "chart"), false);
});


test("Nova overview and forecast use the same Main Workspace ID", () => {
  const overview = read("../../nova/plivexOverview.js");
  assert.doesNotMatch(overview, /legacy_global_workspace_id|global_workspace_nova_analytics|loadGlobalOverview/);
  assert.match(overview, /if \(!workspaceId\) throw/);
  assert.match(overview, /supabase\.rpc\("get_nova_overview", \{ p_workspace_id: workspaceId \}\)/);
  assert.match(overview, /main_workspace_cashflow_forecast", \{ p_workspace_id: workspaceId/);
});

test("Nova Phase 1B home renders a real-data briefing and branded workspace header", () => {
  const home = read("../../nova/NovaHome.tsx");
  const workspace = read("../../nova/NovaWorkspace.tsx");
  const blocks = read("../../nova/blocks.tsx");
  assert.match(home, /toLocaleDateString/);
  assert.ok(blocks.includes("b.type==='briefing'"));
  assert.match(workspace, /Plivex Nova/);
  assert.match(workspace, /BrandMark/);
});
