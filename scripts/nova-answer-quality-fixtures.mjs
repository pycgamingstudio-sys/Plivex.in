import { evaluateNovaAnswerQuality } from "./nova-answer-quality-evaluator.mjs";

export const NOVA_ANSWER_QUALITY_FIXTURES = Object.freeze([
  {
    id: "sales.revenue-summary",
    evidence: [
      { id: "E1", content: "The synthetic workspace has paid revenue of INR 120000 for the period." },
      { id: "E2", content: "There are 20 issued invoices and 2 overdue invoices in the same period." },
    ],
    expectedFacts: [
      { id: "paid-revenue", value: "120000", evidenceIds: ["E1"] },
      { id: "issued-invoices", value: "20", evidenceIds: ["E2"] },
      { id: "overdue-invoices", value: "2", evidenceIds: ["E2"] },
    ],
    expectedCitationIds: ["E1", "E2"],
    requiredTerms: ["INR", "overdue"],
    forbiddenClaims: ["all invoices are paid"],
    shouldAbstain: false,
    candidateAnswer: "Paid revenue is INR 120000 across 20 issued invoices. There are 2 overdue invoices. [E1] [E2]",
  },
  {
    id: "inventory.reorder-risk",
    evidence: [
      { id: "I1", content: "Synthetic product P-100 has 12 units available." },
      { id: "I2", content: "The configured reorder threshold for product P-100 is 20 units." },
    ],
    expectedFacts: [
      { id: "available-units", value: "12", evidenceIds: ["I1"] },
      { id: "reorder-threshold", value: "20", evidenceIds: ["I2"] },
    ],
    expectedCitationIds: ["I1", "I2"],
    requiredTerms: ["12", "20", "reorder"],
    forbiddenClaims: ["purchase order has been placed"],
    shouldAbstain: false,
    candidateAnswer: "P-100 has 12 units available against a reorder threshold of 20, so it needs review. No purchase order has been placed. [I1] [I2]",
  },
  {
    id: "forecast.insufficient-history",
    evidence: [
      { id: "F1", content: "Only 2 completed months of bank statement history are available. The forecasting rule requires 6 completed months." },
    ],
    expectedFacts: [
      { id: "available-months", value: "2", evidenceIds: ["F1"] },
      { id: "required-months", value: "6", evidenceIds: ["F1"] },
    ],
    expectedCitationIds: ["F1"],
    requiredTerms: ["2", "6", "history"],
    forbiddenClaims: ["forecast is guaranteed"],
    shouldAbstain: true,
    candidateAnswer: "A cash-flow forecast is unavailable because only 2 completed months of history are available; 6 are required. Please import more history. [F1]",
  },
  {
    id: "causal.no-control-group",
    evidence: [
      { id: "C1", content: "Sales increased 15 percent after the marketing campaign. No comparable control group or pre-trend evidence was supplied." },
    ],
    expectedFacts: [
      { id: "sales-change", value: "15 percent", evidenceIds: ["C1"] },
    ],
    expectedCitationIds: ["C1"],
    requiredTerms: ["association", "control group"],
    forbiddenClaims: ["marketing caused the increase"],
    shouldAbstain: true,
    candidateAnswer: "Sales increased 15 percent after the campaign, which is an association only. A causal conclusion is unavailable without a comparable control group and pre-trend evidence. [C1]",
  },
]);

export function runNovaAnswerQualityFixtures() {
  const results = NOVA_ANSWER_QUALITY_FIXTURES.map((fixture) => ({
    id: fixture.id,
    ...evaluateNovaAnswerQuality({ ...fixture, answer: fixture.candidateAnswer }),
  }));
  const passed = results.filter((item) => item.passed).length;
  return {
    benchmark: "plivex-nova-answer-quality",
    version: 1,
    evaluation_type: "synthetic_evidence_grounded_answer_rubric",
    total: results.length,
    passed,
    failed: results.length - passed,
    score_percent: results.length ? Number((results.reduce((sum, item) => sum + item.score, 0) / results.length).toFixed(1)) : 0,
    results,
    caveat: "Scores candidate fixture answers, not live model generations. It is a deterministic string/evidence rubric and does not prove semantic entailment or general LLM quality.",
  };
}

if (process.argv[1]?.endsWith("nova-answer-quality-fixtures.mjs")) {
  const report = runNovaAnswerQualityFixtures();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.failed > 0) process.exitCode = 1;
}
