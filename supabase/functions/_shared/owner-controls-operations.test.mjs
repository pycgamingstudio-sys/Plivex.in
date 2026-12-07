import test from "node:test";
import assert from "node:assert/strict";
import { summarizeExecutiveOverview, summarizePerformanceEvidence } from "./owner-controls-operations.mjs";

test("performance evidence calculates percentiles from actual timing samples and remains degraded", () => {
  const result = summarizePerformanceEvidence({
    apiChecks: [{ durationMs: 10 }, { durationMs: 30 }],
    browserChecks: [{ durationMs: 100 }, { durationMs: 200 }, { durationMs: 300 }],
    browserCheckedAt: "2026-12-07T00:00:00.000Z",
    apiCheckedAt: "2026-12-07T00:00:00.000Z",
    checkedAt: "2026-12-07T00:01:00.000Z"
  });
  assert.equal(result.status, "Degraded");
  assert.equal(result.sampleCount, 5);
  assert.equal(result.p50Ms, 100);
  assert.equal(result.p95Ms, 300);
  assert.match(result.summary, /no authenticated business or database performance telemetry/);
});

test("performance evidence stays untested without samples and stale when all samples are old", () => {
  assert.equal(summarizePerformanceEvidence().status, "Untested");
  const stale = summarizePerformanceEvidence({
    publicChecks: [{ durationMs: 120 }],
    publicCheckedAt: "2026-12-06T20:00:00.000Z",
    checkedAt: "2026-12-07T00:00:00.000Z"
  });
  assert.equal(stale.status, "Stale");
});

test("executive overview reports evidence coverage and does not claim health with untested departments", () => {
  const result = summarizeExecutiveOverview({
    moduleStatuses: {
      "API Diagnostics": "Verified healthy",
      "Security Operations Center": "Untested",
      "GitHub & Deployment Center": "Verified healthy"
    },
    openIncidents: 2
  });
  assert.equal(result.status, "Degraded");
  assert.equal(result.counts.verified, 2);
  assert.equal(result.counts.untested, 1);
  assert.equal(result.openIncidents, 2);
});

test("executive overview fails when a department has failed evidence", () => {
  const result = summarizeExecutiveOverview({ moduleStatuses: { "API Diagnostics": "Failed" } });
  assert.equal(result.status, "Failed");
});
