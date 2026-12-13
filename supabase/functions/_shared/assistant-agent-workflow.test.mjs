import test from "node:test";
import assert from "node:assert/strict";
import { createNovaWorkflow, advanceNovaWorkflow, resumeNovaWorkflowAfterApproval } from "./assistant-agent-workflow.mjs";

const make = (overrides = {}) => createNovaWorkflow({
  workflowId: "wf-1", workspaceId: "workspace-1", userId: "user-1",
  steps: [{ type: "read_invoice", inputRef: "invoice-1" }, { type: "summarize", inputRef: "result-1" }],
  now: 1000, ...overrides,
});

test("creates a bounded workflow namespaced to the authenticated workspace and user", () => {
  const result = make();
  assert.equal(result.ok, true);
  assert.equal(result.workflow.idempotencyScope, "workspace-1:user-1:wf-1");
  assert.equal(result.workflow.status, "ready");
  assert.equal(result.workflow.steps.length, 2);
});

test("rejects missing identity, malformed steps and excessive plans", () => {
  assert.equal(createNovaWorkflow({ workflowId: "x", steps: [{ type: "read", inputRef: "r" }] }).error, "INVALID_WORKFLOW_CONTEXT");
  assert.equal(make({ steps: Array.from({ length: 9 }, (_, i) => ({ type: "read", inputRef: String(i) })) }).error, "STEP_LIMIT_EXCEEDED");
  assert.equal(make({ steps: [{ type: "read", inputRef: "" }] }).error, "INVALID_STEP");
});

test("advances one step at a time and completes only after the final step", () => {
  const first = advanceNovaWorkflow(make().workflow, { now: 1100 });
  assert.equal(first.workflow.currentStep, 1);
  assert.equal(first.workflow.status, "ready");
  const second = advanceNovaWorkflow(first.workflow, { now: 1200 });
  assert.equal(second.workflow.currentStep, 2);
  assert.equal(second.workflow.status, "completed");
  assert.equal(advanceNovaWorkflow(second.workflow).error, "WORKFLOW_NOT_RUNNABLE");
});

test("requires a human approval interrupt and resumes only after approval", () => {
  const waiting = advanceNovaWorkflow(make().workflow, { now: 1100, requiresApproval: true });
  assert.equal(waiting.workflow.status, "awaiting_approval");
  assert.equal(resumeNovaWorkflowAfterApproval(waiting.workflow, { approved: false, now: 1200 }).workflow.status, "cancelled");
  const resumed = resumeNovaWorkflowAfterApproval(waiting.workflow, { approved: true, now: 1200 });
  assert.equal(resumed.workflow.status, "ready");
  assert.equal(advanceNovaWorkflow(resumed.workflow, { now: 1300 }).workflow.currentStep, 1);
});

test("enforces deadline and cancellation without executing later steps", () => {
  assert.equal(advanceNovaWorkflow(make({ deadlineMs: 1000 }).workflow, { now: 20000 }).workflow.failure, "DEADLINE_EXCEEDED");
  assert.equal(advanceNovaWorkflow(make().workflow, { cancelled: true }).workflow.status, "cancelled");
});


test("low-stock summaries disclose when the 500-row inventory scan is capped", async () => {
  const { summarizeNovaLowStockInventory } = await import("./assistant-agent-workflow.mjs");
  const rows = Array.from({ length: 500 }, (_, index) => ({ id: String(index), name: "Item " + index, quantity: 1, low_stock: index < 4 ? 2 : 0 }));
  const result = summarizeNovaLowStockInventory(rows, 640);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.coverage.scannedRows, 500);
  assert.equal(result.coverage.totalRows, 640);
  assert.match(result.summary, /first 500 of 640 stock rows; scan incomplete/);
  assert.equal(result.evidenceRefs.length, 4);
});

test("low-stock summaries report complete coverage when all rows were scanned", async () => {
  const { summarizeNovaLowStockInventory } = await import("./assistant-agent-workflow.mjs");
  const result = summarizeNovaLowStockInventory([{ id: "1", name: "Item", quantity: 1, low_stock: 2 }], 1);
  assert.equal(result.coverage.complete, true);
  assert.match(result.summary, /1 low-stock items found across 1 stock rows/);
});
