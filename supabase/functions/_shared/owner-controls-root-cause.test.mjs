import test from "node:test";
import assert from "node:assert/strict";
import { summarizeOwnerRootCauses } from "./owner-controls-root-cause.mjs";

test("root-cause triage creates evidence-linked findings for degraded departments", () => {
  const result = summarizeOwnerRootCauses({
    moduleStatuses: {
      "API Diagnostics": "Failed",
      "Global Country Operations": "Degraded",
      "Revenue & Subscription Intelligence": "Verified healthy",
      "Button & Workflow Verification": "Untested"
    },
    moduleSummaries: {
      "API Diagnostics": "Two protected endpoints returned unexpected responses.",
      "Global Country Operations": "101/101 checks passed; issuance remains gated."
    },
    openIncidents: 2
  });
  assert.equal(result.status, "Verified healthy");
  assert.equal(result.departmentsEvaluated, 4);
  assert.equal(result.findingCount, 2);
  assert.equal(result.coverageGapCount, 1);
  assert.equal(result.findings[0].module, "API Diagnostics");
  assert.match(result.findings[0].recommendedNextStep, /authenticated business operations/);
  assert.equal(result.findings[0].confidence, "limited");
  assert.equal(result.openIncidents, 2);
});

test("root-cause triage keeps untested departments as coverage gaps, not failures", () => {
  const result = summarizeOwnerRootCauses({
    moduleStatuses: { "Customer Management": "Untested", "AI Repair Engineer (guided)": "Not configured" }
  });
  assert.equal(result.findingCount, 0);
  assert.deepEqual(result.coverageGaps, [
    { module: "Customer Management", status: "Untested" },
    { module: "AI Repair Engineer (guided)", status: "Not configured" }
  ]);
});

test("empty evidence stays untested and does not invent a root cause", () => {
  const result = summarizeOwnerRootCauses();
  assert.equal(result.status, "Untested");
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.coverageGaps, []);
});

test("triage is bounded and excludes arbitrary input fields", () => {
  const moduleStatuses = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`Department ${index}`, "Failed"]));
  const result = summarizeOwnerRootCauses({ moduleStatuses, moduleSummaries: { "Department 0": "redacted technical evidence" } });
  assert.equal(result.findings.length, 15);
  assert.equal(JSON.stringify(result).includes("customerEmail"), false);
  assert.equal(JSON.stringify(result).includes("rawPrompt"), false);
  assert.equal(JSON.stringify(result).includes("rawLogs"), false);
});
