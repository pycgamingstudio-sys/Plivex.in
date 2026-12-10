const MAX_EVIDENCE = 40;
const MAX_EVAL_CASES = 5000;
const ALLOWED_SCOPES = new Set(["personal", "workspace", "global_anonymized"]);
const ALLOWED_CHANGE_TYPES = new Set(["prompt", "retrieval", "routing", "tool_contract", "model_candidate"]);
const TERMINAL = new Set(["rejected", "rolled_back", "released"]);

const clean = (value, max = 120) => String(value ?? "").trim().slice(0, max);
const finite = (value) => typeof value === "number" && Number.isFinite(value);

export function createNovaLearningCandidate(input = {}) {
  const id = clean(input.id, 80);
  const workspaceId = clean(input.workspaceId, 80);
  const scope = clean(input.scope, 32);
  const changeType = clean(input.changeType, 32);
  const evidenceIds = Array.isArray(input.evidenceIds) ? [...new Set(input.evidenceIds.map((v) => clean(v, 100)).filter(Boolean))].slice(0, MAX_EVIDENCE) : [];
  const anonymized = input.anonymized === true;

  if (!id || (scope !== "global_anonymized" && !workspaceId) || !ALLOWED_SCOPES.has(scope) || !ALLOWED_CHANGE_TYPES.has(changeType)) {
    return { ok: false, error: "INVALID_CANDIDATE_CONTEXT" };
  }
  if (!evidenceIds.length) return { ok: false, error: "VERIFIED_EVIDENCE_REQUIRED" };
  if (scope === "global_anonymized" && !anonymized) {
    return { ok: false, error: "GLOBAL_DATA_REQUIRES_ANONYMIZATION_AND_APPROVAL" };
  }
  if (scope !== "global_anonymized" && anonymized) {
    return { ok: false, error: "UNEXPECTED_ANONYMIZATION_FLAG" };
  }
  return {
    ok: true,
    candidate: {
      id, workspaceId: scope === "global_anonymized" ? null : workspaceId, scope, changeType, evidenceIds,
      status: "proposed",
      anonymized,
      createdAt: finite(input.now) ? input.now : Date.now(),
      version: Math.max(1, Math.min(100000, Number.isInteger(input.version) ? input.version : 1)),
      ownerApproved: false,
      evaluation: null,
      release: null,
    },
  };
}

export function evaluateNovaLearningCandidate(candidate, result = {}) {
  if (!candidate || candidate.status !== "proposed") return { ok: false, error: "CANDIDATE_NOT_EVALUABLE" };
  const cases = Number(result.caseCount);
  const baseline = result.baseline ?? {};
  const proposed = result.proposed ?? {};
  const metrics = ["quality", "grounding", "safety"];
  if (!Number.isInteger(cases) || cases < 1 || cases > MAX_EVAL_CASES) return { ok: false, error: "INVALID_EVALUATION_CASE_COUNT" };
  if (!metrics.every((key) => finite(baseline[key]) && finite(proposed[key]) && baseline[key] >= 0 && baseline[key] <= 1 && proposed[key] >= 0 && proposed[key] <= 1)) {
    return { ok: false, error: "INVALID_EVALUATION_METRICS" };
  }
  const regressions = metrics.filter((key) => proposed[key] < baseline[key]);
  const passed = regressions.length === 0 && result.adversarialPassed === true && result.workspaceIsolationPassed === true;
  return {
    ok: true,
    candidate: {
      ...candidate,
      status: "evaluated",
      evaluation: {
        caseCount: cases,
        baseline: Object.fromEntries(metrics.map((key) => [key, baseline[key]])),
        proposed: Object.fromEntries(metrics.map((key) => [key, proposed[key]])),
        regressions,
        adversarialPassed: result.adversarialPassed === true,
        workspaceIsolationPassed: result.workspaceIsolationPassed === true,
        passed,
        evaluatedAt: finite(result.now) ? result.now : Date.now(),
      },
    },
  };
}

export function approveNovaLearningRelease(candidate, { ownerId, approved = false, now = Date.now() } = {}) {
  if (!candidate || candidate.status !== "evaluated" || !candidate.evaluation?.passed) {
    return { ok: false, error: "PASSING_EVALUATION_REQUIRED" };
  }
  const approver = clean(ownerId, 80);
  if (!approver || approved !== true) return { ok: false, error: "EXPLICIT_OWNER_APPROVAL_REQUIRED" };
  return {
    ok: true,
    candidate: {
      ...candidate,
      status: "approved",
      ownerApproved: true,
      release: { approvedBy: approver, approvedAt: finite(now) ? now : Date.now(), staged: false },
    },
  };
}

export function markNovaLearningStaged(candidate, { deploymentId, now = Date.now() } = {}) {
  if (!candidate || candidate.status !== "approved" || !candidate.ownerApproved) return { ok: false, error: "OWNER_APPROVAL_REQUIRED" };
  const id = clean(deploymentId, 100);
  if (!id) return { ok: false, error: "DEPLOYMENT_REFERENCE_REQUIRED" };
  return {
    ok: true,
    candidate: {
      ...candidate,
      status: "staged",
      release: { ...candidate.release, deploymentId: id, staged: true, stagedAt: finite(now) ? now : Date.now() },
    },
  };
}

export function rollbackNovaLearningCandidate(candidate, { reason, previousVersion, now = Date.now() } = {}) {
  if (!candidate || !["approved", "staged", "released"].includes(candidate.status)) return { ok: false, error: "CANDIDATE_NOT_ROLLBACKABLE" };
  const detail = clean(reason, 240);
  const version = Number(previousVersion);
  if (!detail || !Number.isInteger(version) || version < 1 || version >= candidate.version) return { ok: false, error: "INVALID_ROLLBACK_TARGET" };
  return {
    ok: true,
    candidate: {
      ...candidate,
      status: "rolled_back",
      release: { ...candidate.release, rollback: { reason: detail, restoredVersion: version, rolledBackAt: finite(now) ? now : Date.now() } },
    },
  };
}

export function isNovaLearningCandidateTerminal(candidate) {
  return Boolean(candidate && TERMINAL.has(candidate.status));
}
