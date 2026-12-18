import test from "node:test";
import assert from "node:assert/strict";
import { getPipelineDealRisks } from "./pipeline-health.js";

const now = Date.parse("2026-12-17T12:00:00.000Z");
const deals = [
  { lead_id: "late", pipeline_id: "p1", expected_close: "2026-12-16", updated_at: "2026-12-16T12:00:00Z" },
  { lead_id: "stale", pipeline_id: "p1", expected_close: "2026-12-20", updated_at: "2026-12-01T12:00:00Z" },
  { lead_id: "fresh", pipeline_id: "p1", expected_close: "2026-12-20", updated_at: "2026-12-16T12:00:00Z" },
  { lead_id: "won", pipeline_id: "p1", expected_close: "2026-12-01", updated_at: "2026-12-01T12:00:00Z" },
];
const report = [
  { lead_id: "late", name: "Late deal", kind: "open" },
  { lead_id: "stale", name: "Stale deal", kind: "open" },
  { lead_id: "fresh", name: "Fresh deal", kind: "open" },
  { lead_id: "won", name: "Won deal", kind: "won" },
];

test("pipeline health flags overdue open deals before stale deals", () => {
  const result = getPipelineDealRisks(deals, report, { today: "2026-12-17", now });
  assert.deepEqual(result.map(item => [item.lead_id, item.risk]), [["late", "overdue"], ["stale", "stale"]]);
  assert.equal(result[0].name, "Late deal");
});

test("pipeline health ignores closed deals and missing report records", () => {
  const result = getPipelineDealRisks([deals[3], deals[2]], [report[3]], { today: "2026-12-17", now });
  assert.deepEqual(result, []);
});

test("pipeline health honors the configured staleness window", () => {
  const result = getPipelineDealRisks([deals[1]], [report[1]], { today: "2026-12-17", now, staleAfterDays: 30 });
  assert.deepEqual(result, []);
});
