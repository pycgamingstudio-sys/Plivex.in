import test from "node:test";
import assert from "node:assert/strict";
import { analyzeNovaCausalEvidence } from "./assistant-causal-analysis.mjs";

const series = (values, currency = "INR") => values.map((value, index) => ({
  period: "2026-" + String(index + 1).padStart(2, "0"), value, currency, sampleSize: 100,
}));
const base = {
  interventionPeriod: "2026-04", currency: "INR", outcomeDefinition: "monthly net revenue", interventionDefined: true, confoundersReviewed: true, controlGroupComparable: true,
  treatedSeries: series([10, 11, 12, 16, 17, 18]),
  controlSeries: series([5, 6, 7, 8, 9, 10]),
};

test("computes a difference-in-differences estimate only with matched parallel pre-trends", () => {
  const result = analyzeNovaCausalEvidence(base);
  assert.equal(result.ok, true);
  assert.equal(result.status, "assumption_bounded_estimate");
  assert.equal(result.differenceInDifferences, 3);
  assert.equal(result.causalEstimateAvailable, true);
});

test("abstains when intervention or confounder review is missing", () => {
  assert.equal(analyzeNovaCausalEvidence({ ...base, confoundersReviewed: false }).error, "INTERVENTION_CONTROL_AND_CONFOUNDER_REVIEW_REQUIRED");
  assert.equal(analyzeNovaCausalEvidence({ ...base, controlGroupComparable: false }).error, "INTERVENTION_CONTROL_AND_CONFOUNDER_REVIEW_REQUIRED");
});

test("reports association only when pre-trends are not compatible", () => {
  const result = analyzeNovaCausalEvidence({ ...base, treatedSeries: series([10, 14, 18, 22, 23, 24]) });
  assert.equal(result.status, "association_only");
  assert.equal(result.causalEstimateAvailable, false);
});

test("rejects mismatched currencies, missing periods, duplicates and short pre/post windows", () => {
  assert.equal(analyzeNovaCausalEvidence({ ...base, controlSeries: series([5, 6, 7, 8, 9, 10], "USD") }).error, "INVALID_OR_UNMATCHED_OBSERVATIONS");
  assert.equal(analyzeNovaCausalEvidence({ ...base, treatedSeries: series([10, 11, 12, 16, 17]) , controlSeries: series([5, 6, 7, 8, 9]) }).error, "THREE_PRE_AND_POST_PERIODS_REQUIRED");
  const duplicate = { ...base, treatedSeries: [...base.treatedSeries, { ...base.treatedSeries[5] }], controlSeries: [...base.controlSeries, { ...base.controlSeries[5] }] };
  assert.equal(analyzeNovaCausalEvidence(duplicate).error, "INVALID_OR_UNMATCHED_OBSERVATIONS");
  const gapSeries = (items) => items.map((x,i)=>i>=3?{...x,period:"2026-"+String(i+2).padStart(2,"0")}:x);
  const gap = { ...base, treatedSeries: gapSeries(base.treatedSeries), controlSeries: gapSeries(base.controlSeries) };
  assert.equal(analyzeNovaCausalEvidence(gap).error, "CONSECUTIVE_MONTHS_REQUIRED");
});
