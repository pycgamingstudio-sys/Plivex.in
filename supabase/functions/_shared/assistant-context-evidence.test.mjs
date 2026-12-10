import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaContextEvidence } from "./assistant-context-evidence.mjs";

test("reports bounded record coverage, unavailable modules and graph truncation", () => {
  const evidence = buildNovaContextEvidence({
    liveContext: {
      records: { invoices: [{ id: "i1" }, { id: "i2" }], clients: [{ id: "c1" }] },
      unavailableModules: ["expenses", "expenses", ""],
      warning: "Some data could not be loaded",
    },
    globalBusinessContext: { context_unavailable: true },
    relationshipGraph: { edge_count: 120, truncated: true, completeness: "bounded_recent_context" },
  });
  assert.equal(evidence.workspaceModulesLoaded, 2);
  assert.equal(evidence.workspaceRecordCounts.invoices, 2);
  assert.deepEqual(evidence.unavailableModules, ["expenses"]);
  assert.equal(evidence.aggregateContextAvailable, false);
  assert.equal(evidence.aggregateContextUnavailable, true);
  assert.equal(evidence.relationshipGraph.truncated, true);
  assert.equal(evidence.completeness, "partial_or_capped");
});

test("does not imply full workspace coverage when lists are empty or omitted", () => {
  const evidence = buildNovaContextEvidence({ liveContext: { records: {} } });
  assert.equal(evidence.scope, "bounded_recent_context");
  assert.match(evidence.note, /do not prove that every workspace record was searched/);
});
