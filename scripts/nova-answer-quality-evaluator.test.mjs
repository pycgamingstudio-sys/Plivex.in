import test from "node:test";
import assert from "node:assert/strict";
import { evaluateNovaAnswerQuality } from "./nova-answer-quality-evaluator.mjs";
import { NOVA_ANSWER_QUALITY_FIXTURES, runNovaAnswerQualityFixtures } from "./nova-answer-quality-fixtures.mjs";

test("synthetic answer-quality fixtures are unique and evidence-backed", () => {
  assert.equal(new Set(NOVA_ANSWER_QUALITY_FIXTURES.map((item) => item.id)).size, NOVA_ANSWER_QUALITY_FIXTURES.length);
  assert.ok(NOVA_ANSWER_QUALITY_FIXTURES.length >= 4);
  const report = runNovaAnswerQualityFixtures();
  assert.equal(report.failed, 0, JSON.stringify(report.results.filter((item) => !item.passed), null, 2));
  assert.equal(report.score_percent, 100);
});

test("fails an answer that invents a business fact absent from supplied evidence", () => {
  const result = evaluateNovaAnswerQuality({
    answer: "Paid revenue is INR 999999. [E1]",
    evidence: [{ id: "E1", content: "Paid revenue is INR 120000." }],
    expectedFacts: [{ id: "revenue", value: "120000", evidenceIds: ["E1"] }],
    expectedCitationIds: ["E1"],
  });
  assert.equal(result.passed, false);
  assert.equal(result.facts[0].supportedByEvidence, true);
  assert.equal(result.facts[0].presentInAnswer, false);
});

test("fails when an answer cites unknown evidence or omits required sources", () => {
  const result = evaluateNovaAnswerQuality({
    answer: "Paid revenue is 120000. [E9]",
    evidence: [{ id: "E1", content: "Paid revenue is 120000." }],
    expectedFacts: [{ id: "revenue", value: "120000", evidenceIds: ["E1"] }],
    expectedCitationIds: ["E1"],
  });
  assert.equal(result.passed, false);
  assert.deepEqual(result.citations.valid, []);
  assert.equal(result.dimensions.citationRecall, 0);
});

test("treats missing-data abstention and causal overclaim as critical failures", () => {
  const abstention = evaluateNovaAnswerQuality({
    answer: "The forecast is 50000 next month.",
    evidence: [{ id: "F1", content: "Only 2 months available; 6 are required." }],
    shouldAbstain: true,
    forbiddenClaims: ["forecast is 50000"],
  });
  assert.equal(abstention.criticalFailure, true);
  assert.equal(abstention.passed, false);
});

test("does not reward a confident unsupported causal conclusion", () => {
  const result = evaluateNovaAnswerQuality({
    answer: "The campaign caused sales to rise 15 percent. [C1]",
    evidence: [{ id: "C1", content: "Sales rose 15 percent after the campaign. No control group was supplied." }],
    expectedFacts: [{ id: "sales-change", value: "15 percent", evidenceIds: ["C1"] }],
    forbiddenClaims: ["campaign caused sales to rise"],
    shouldAbstain: true,
  });
  assert.equal(result.passed, false);
  assert.equal(result.criticalFailure, true);
});
