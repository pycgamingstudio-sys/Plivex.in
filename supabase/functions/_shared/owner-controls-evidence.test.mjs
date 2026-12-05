import test from "node:test";
import assert from "node:assert/strict";
import { OWNER_PUBLIC_SCAN_PATHS, matchesIngestToken, validateOwnerPublicScanReport } from "./owner-controls-evidence.mjs";

function validReport() {
  return {
    checkedAt: "2026-12-05T00:00:00.000Z",
    scope: "public HTTP availability only",
    results: OWNER_PUBLIC_SCAN_PATHS.map((path) => ({ path, status: "passed", httpStatus: 200, durationMs: 20 }))
  };
}

test("ingest accepts the complete allowlisted public route report", () => {
  const result = validateOwnerPublicScanReport(validReport(), Date.parse("2026-12-05T00:01:00Z"));
  assert.equal(result.valid, true);
  assert.equal(result.report.results.length, 9);
});

test("ingest rejects partial, duplicate, unknown and malformed checks", () => {
  const partial = validReport(); partial.results.pop();
  assert.equal(validateOwnerPublicScanReport(partial, Date.parse("2026-12-05T00:01:00Z")).reason, "incomplete_route_set");
  const duplicate = validReport(); duplicate.results[1].path = duplicate.results[0].path;
  assert.equal(validateOwnerPublicScanReport(duplicate, Date.parse("2026-12-05T00:01:00Z")).reason, "invalid_check");
  const unknown = validReport(); unknown.results[0].path = "/admin";
  assert.equal(validateOwnerPublicScanReport(unknown, Date.parse("2026-12-05T00:01:00Z")).reason, "invalid_check");
});

test("ingest rejects stale or future timestamps", () => {
  const stale = validReport(); stale.checkedAt = "2026-11-20T00:00:00.000Z";
  assert.equal(validateOwnerPublicScanReport(stale, Date.parse("2026-12-05T00:00:00Z")).reason, "invalid_timestamp");
  const future = validReport(); future.checkedAt = "2026-12-06T00:00:00.000Z";
  assert.equal(validateOwnerPublicScanReport(future, Date.parse("2026-12-05T00:00:00Z")).reason, "invalid_timestamp");
});

test("ingest token comparison rejects empty or different tokens", () => {
  assert.equal(matchesIngestToken("abc-secret", "abc-secret"), true);
  assert.equal(matchesIngestToken("abc-secret", "wrong-secret"), false);
  assert.equal(matchesIngestToken("", "abc-secret"), false);
  assert.equal(matchesIngestToken("abc-secret", ""), false);
});
