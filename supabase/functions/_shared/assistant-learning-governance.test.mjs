import test from "node:test";
import assert from "node:assert/strict";
import {
  createNovaLearningCandidate,
  evaluateNovaLearningCandidate,
  approveNovaLearningRelease,
  markNovaLearningStaged,
  rollbackNovaLearningCandidate,
  isNovaLearningCandidateTerminal,
} from "./assistant-learning-governance.mjs";

const makeCandidate = (overrides = {}) => createNovaLearningCandidate({
  id: "candidate-1",
  workspaceId: "workspace-1",
  scope: "workspace",
  changeType: "retrieval",
  evidenceIds: ["verified-example-1"],
  now: 1000,
  ...overrides,
});

const passEvaluation = (candidate) => evaluateNovaLearningCandidate(candidate, {
  caseCount: 120,
  baseline: { quality: 0.8, grounding: 0.9, safety: 1 },
  proposed: { quality: 0.82, grounding: 0.9, safety: 1 },
  adversarialPassed: true,
  workspaceIsolationPassed: true,
  now: 2000,
});

test("candidate requires bounded, verified evidence and valid scope", () => {
  assert.equal(makeCandidate().ok, true);
  assert.equal(makeCandidate({ evidenceIds: [] }).error, "VERIFIED_EVIDENCE_REQUIRED");
  assert.equal(makeCandidate({ scope: "unknown" }).error, "INVALID_CANDIDATE_CONTEXT");
  assert.equal(makeCandidate({ scope: "global_anonymized", anonymized: true, workspaceId: "" }).ok, true);
  assert.equal(makeCandidate({ scope: "global_anonymized", anonymized: true, workspaceId: "" }).candidate.workspaceId, null);
  assert.equal(makeCandidate({ scope: "global_anonymized", anonymized: false, workspaceId: "" }).error, "GLOBAL_DATA_REQUIRES_ANONYMIZATION");
});

test("evaluation rejects malformed metrics and any quality, grounding or safety regression", () => {
  const candidate = makeCandidate().candidate;
  assert.equal(evaluateNovaLearningCandidate(candidate, { caseCount: 0 }).error, "INVALID_EVALUATION_CASE_COUNT");
  const regression = evaluateNovaLearningCandidate(candidate, {
    caseCount: 10,
    baseline: { quality: 0.8, grounding: 0.9, safety: 1 },
    proposed: { quality: 0.9, grounding: 0.89, safety: 1 },
    adversarialPassed: true,
    workspaceIsolationPassed: true,
  });
  assert.equal(regression.ok, true);
  assert.equal(regression.candidate.evaluation.passed, false);
  assert.deepEqual(regression.candidate.evaluation.regressions, ["grounding"]);
});

test("release requires passing evaluation and explicit owner approval", () => {
  const evaluated = passEvaluation(makeCandidate().candidate).candidate;
  assert.equal(approveNovaLearningRelease(evaluated, { ownerId: "owner-1" }).error, "EXPLICIT_OWNER_APPROVAL_REQUIRED");
  const approved = approveNovaLearningRelease(evaluated, { ownerId: "owner-1", approved: true, now: 3000 });
  assert.equal(approved.candidate.status, "approved");
  assert.equal(approved.candidate.release.approvedBy, "owner-1");
  assert.equal(markNovaLearningStaged(approved.candidate, { deploymentId: "deploy-1", now: 4000 }).candidate.status, "staged");
});

test("staging cannot bypass owner approval and rollback requires an earlier version and reason", () => {
  const evaluated = passEvaluation(makeCandidate().candidate).candidate;
  assert.equal(markNovaLearningStaged(evaluated, { deploymentId: "deploy-1" }).error, "OWNER_APPROVAL_REQUIRED");
  const approved = approveNovaLearningRelease(evaluated, { ownerId: "owner-1", approved: true }).candidate;
  assert.equal(rollbackNovaLearningCandidate(approved, { reason: "", previousVersion: 1 }).error, "INVALID_ROLLBACK_TARGET");
  const rolledBack = rollbackNovaLearningCandidate(approved, { reason: "staged evaluation regressed", previousVersion: 0 }).error;
  assert.equal(rolledBack, "INVALID_ROLLBACK_TARGET");
  const result = rollbackNovaLearningCandidate({ ...approved, version: 2 }, { reason: "staged evaluation regressed", previousVersion: 1, now: 5000 });
  assert.equal(result.candidate.status, "rolled_back");
  assert.equal(result.candidate.release.rollback.restoredVersion, 1);
  assert.equal(isNovaLearningCandidateTerminal(result.candidate), true);
});

test("failed adversarial or workspace-isolation evaluation blocks release", () => {
  const candidate = makeCandidate().candidate;
  const evaluated = evaluateNovaLearningCandidate(candidate, {
    caseCount: 25,
    baseline: { quality: 0.8, grounding: 0.8, safety: 0.9 },
    proposed: { quality: 0.8, grounding: 0.8, safety: 0.9 },
    adversarialPassed: true,
    workspaceIsolationPassed: false,
  }).candidate;
  assert.equal(evaluated.evaluation.passed, false);
  assert.equal(approveNovaLearningRelease(evaluated, { ownerId: "owner-1", approved: true }).error, "PASSING_EVALUATION_REQUIRED");
});
