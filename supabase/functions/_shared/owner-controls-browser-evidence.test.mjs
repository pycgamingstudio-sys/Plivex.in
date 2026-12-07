import test from "node:test";
import assert from "node:assert/strict";
import { validateOwnerBrowserScanReport } from "./owner-controls-evidence.mjs";

const routes = ["/","/pricing","/features","/about","/login","/register","/privacy-policy","/terms-of-service","/contact-us"];
const results = ["desktop","mobile"].flatMap((viewport) => routes.map((path) => ({
  path, viewport, status: "passed", httpStatus: 200, durationMs: 50,
  titlePresent: true, bodyVisible: true, pageErrors: 0, failedAssets: 0,
  horizontalOverflow: false, reason: null
})));
const report = {
  checkedAt: "2026-12-07T10:00:00.000Z",
  scope: "public browser rendering and asset checks",
  browser: "chromium",
  results
};

test("accepts the exact 18-check desktop/mobile route matrix", () => {
  const validation = validateOwnerBrowserScanReport(report, Date.parse("2026-12-07T10:01:00.000Z"));
  assert.equal(validation.valid, true);
  assert.equal(validation.report.results.length, 18);
});

test("rejects incomplete, duplicated and inconsistent browser evidence", () => {
  const now = Date.parse("2026-12-07T10:01:00.000Z");
  assert.equal(validateOwnerBrowserScanReport({ ...report, results: results.slice(0, 17) }, now).valid, false);
  assert.equal(validateOwnerBrowserScanReport({ ...report, results: [...results.slice(0, 17), results[0]] }, now).valid, false);
  const inconsistent = results.map((item, index) => index === 0 ? { ...item, status: "failed" } : item);
  assert.equal(validateOwnerBrowserScanReport({ ...report, results: inconsistent }, now).reason, "inconsistent_browser_status");
  const future = { ...report, checkedAt: "2027-01-01T00:00:00.000Z" };
  assert.equal(validateOwnerBrowserScanReport(future, Date.parse("2026-12-07T10:01:00.000Z")).reason, "invalid_timestamp");
});
