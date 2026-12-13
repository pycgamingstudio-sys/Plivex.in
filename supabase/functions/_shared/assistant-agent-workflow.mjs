const MAX_STEPS = 8;
const MAX_DEADLINE_MS = 24 * 60 * 60 * 1000;

const boundedText = (value, max = 120) => String(value ?? "").trim().slice(0, max);

/** @param {{workflowId?: string, workspaceId?: string, userId?: string, steps?: Array<{type: string, inputRef: string}>, now?: number, deadlineMs?: number, maxSteps?: number}} options @returns {{ok: true, workflow: {id: string, workspaceId: string, userId: string, status: string, createdAt: number, deadlineAt: number, currentStep: number, steps: Array<{id: string, type: string, inputRef: string, status: string}>, approvalRequired: boolean, idempotencyScope: string}} | {ok: false, error: string}} */
export function createNovaWorkflow({ workflowId, workspaceId, userId, steps, now = Date.now(), deadlineMs = 15 * 60 * 1000, maxSteps = MAX_STEPS } = {}) {
  const id = boundedText(workflowId, 80);
  const workspace = boundedText(workspaceId, 80);
  const user = boundedText(userId, 80);
  if (!id || !workspace || !user || !Array.isArray(steps) || !steps.length) {
    return { ok: false, error: "INVALID_WORKFLOW_CONTEXT" };
  }
  const limit = Math.max(1, Math.min(MAX_STEPS, Number.isInteger(maxSteps) ? maxSteps : MAX_STEPS));
  if (steps.length > limit) return { ok: false, error: "STEP_LIMIT_EXCEEDED" };
  const normalized = steps.map((step, index) => {
    const type = boundedText(step?.type, 48);
    const inputRef = boundedText(step?.inputRef, 120);
    if (!type || !inputRef) return null;
    return { id: "step-" + (index + 1), type, inputRef, status: "pending" };
  });
  if (normalized.some((step) => !step)) return { ok: false, error: "INVALID_STEP" };
  const budget = Math.max(1000, Math.min(MAX_DEADLINE_MS, Number(deadlineMs) || 15_000));
  return {
    ok: true,
    workflow: {
      id, workspaceId: workspace, userId: user,
      status: "ready", createdAt: now, deadlineAt: now + budget,
      currentStep: 0, steps: normalized,
      approvalRequired: false, idempotencyScope: workspace + ":" + user + ":" + id,
    },
  };
}

export function advanceNovaWorkflow(workflow, { now = Date.now(), outcome = "completed", requiresApproval = false, cancelled = false } = {}) {
  if (!workflow || !Array.isArray(workflow.steps)) return { ok: false, error: "INVALID_WORKFLOW" };
  if (workflow.status === "completed" || workflow.status === "failed" || workflow.status === "cancelled" || workflow.status === "awaiting_approval") {
    return { ok: false, error: "WORKFLOW_NOT_RUNNABLE" };
  }
  if (cancelled) return { ok: true, workflow: { ...workflow, status: "cancelled" } };
  if (now >= workflow.deadlineAt) return { ok: true, workflow: { ...workflow, status: "failed", failure: "DEADLINE_EXCEEDED" } };
  if (requiresApproval) return { ok: true, workflow: { ...workflow, status: "awaiting_approval", approvalRequired: true } };
  if (outcome !== "completed") return { ok: true, workflow: { ...workflow, status: "failed", failure: boundedText(outcome, 80) || "STEP_FAILED" } };
  const index = workflow.currentStep;
  if (index >= workflow.steps.length) return { ok: true, workflow: { ...workflow, status: "completed" } };
  const steps = workflow.steps.map((step, stepIndex) => stepIndex === index ? { ...step, status: "completed" } : step);
  const next = index + 1;
  return { ok: true, workflow: { ...workflow, steps, currentStep: next, status: next === steps.length ? "completed" : "ready" } };
}

export function resumeNovaWorkflowAfterApproval(workflow, { approved = false, now = Date.now() } = {}) {
  if (!workflow || workflow.status !== "awaiting_approval") return { ok: false, error: "APPROVAL_NOT_PENDING" };
  if (now >= workflow.deadlineAt) return { ok: true, workflow: { ...workflow, status: "failed", failure: "DEADLINE_EXCEEDED" } };
  if (!approved) return { ok: true, workflow: { ...workflow, status: "cancelled", approvalRequired: false } };
  return { ok: true, workflow: { ...workflow, status: "ready", approvalRequired: false } };
}


export function summarizeNovaLowStockInventory(rows, totalRows) {
  const sourceRows = Array.isArray(rows) ? rows : [];
  const lowStock = sourceRows.filter((item) => item?.low_stock !== null && item?.low_stock !== undefined
    && Number.isFinite(Number(item.quantity)) && Number.isFinite(Number(item.low_stock))
    && Number(item.quantity) <= Number(item.low_stock));
  const total = Number.isInteger(totalRows) && totalRows >= 0 ? totalRows : null;
  const complete = total !== null && total <= sourceRows.length;
  const summary = complete
    ? String(lowStock.length) + " low-stock items found across " + String(sourceRows.length) + " stock rows."
    : "At least " + String(lowStock.length) + " low-stock items found among the first " + String(sourceRows.length)
      + (total === null ? " of an unknown number" : " of " + String(total)) + " stock rows; scan incomplete.";
  return {
    summary,
    evidenceRefs: lowStock.slice(0, 50).map((item) => ({ itemId: item.id, itemName: String(item.name || "").slice(0, 100) })),
    coverage: { scannedRows: sourceRows.length, totalRows: total, complete },
  };
}
