import test from "node:test";
import assert from "node:assert/strict";
import { getAssistantRequestPolicy } from "./assistant-request-policy.mjs";
import { validateAssistantAction } from "./assistant-action-validation.mjs";
import { normalizeAssistantActionBatch } from "./assistant-tool-registry.mjs";
import { rankNovaDocumentKnowledgeRows } from "./assistant-document-knowledge.mjs";
import { isAffirmativeConfirmation } from "../../../src/lib/assistant-confirmation-intent.mjs";
import { buildNovaMetricPersistenceRow } from "./assistant-metric-persistence.mjs";

test("classifies read-only, business and multi-step requests without escalating simple chat", () => {
  assert.equal(getAssistantRequestPolicy().requestClass, "simple");
  assert.equal(getAssistantRequestPolicy({ needsWorkspaceContext: true }).requestClass, "business");
  assert.equal(getAssistantRequestPolicy({ intentCount: 2, hasWriteIntent: true }).requestClass, "multi_step");
});

test("model-proposed write actions remain allow-listed, validated and bounded", () => {
  const valid = { type: "create_client", payload: { name: "Acme" } };
  const result = normalizeAssistantActionBatch([valid], validateAssistantAction);
  assert.equal(result.error, null);
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].payload.name, "Acme");

  assert.equal(normalizeAssistantActionBatch([{ type: "delete_workspace", payload: {} }], validateAssistantAction).error, "UNSUPPORTED_OR_INVALID_ACTION");
  assert.equal(normalizeAssistantActionBatch(Array.from({ length: 11 }, () => valid), validateAssistantAction).error, "TOO_MANY_ACTIONS");
  assert.equal(normalizeAssistantActionBatch([valid, { type: "create_client", payload: {} }], validateAssistantAction).error, "UNSUPPORTED_OR_INVALID_ACTION");
  assert.equal(normalizeAssistantActionBatch([valid, valid], validateAssistantAction).actions.length, 1);
});

test("document retrieval returns only opted-in matching sources with bounded excerpts", () => {
  const rows = [
    { id: "a1", document_type: "invoice", created_at: "2026-12-01T00:00:00Z", extracted_data: { knowledge_enabled: true, source_name: "Invoice A", document_text: "Invoice A contains payment terms net thirty days and due date 2026-12-30." } },
    { id: "a2", document_type: "invoice", created_at: "2026-12-02T00:00:00Z", extracted_data: { knowledge_enabled: false, source_name: "Private Invoice", document_text: "Payment terms net thirty days." } },
    { id: "a3", document_type: "invoice", created_at: "2026-12-03T00:00:00Z", extracted_data: { knowledge_enabled: true, source_name: "Unrelated", document_text: "A delivery address and product catalogue." } },
  ];
  const found = rankNovaDocumentKnowledgeRows(rows, "What are the payment terms?", { limit: 5 });
  assert.equal(found.length, 1);
  assert.equal(found[0].source_ref, "DOC-A1");
  assert.match(found[0].snippet, /payment terms/i);
  assert.ok(found[0].snippet.length <= 900);
});

test("confirmation parser accepts explicit affirmative replies but rejects ambiguity", () => {
  for (const phrase of ["yes", "haan", "bilkul", "confirm", "ठीक है"]) assert.equal(isAffirmativeConfirmation(phrase), true);
  for (const phrase of ["yes, but change the amount", "maybe", "not now", "cancel", "yes and send it"]) assert.equal(isAffirmativeConfirmation(phrase), false);
});

test("operational metrics exclude prompt, response, tenant and customer payloads", () => {
  const row = buildNovaMetricPersistenceRow({
    request_id: "req-42", request_class: "business", provider: "gemini", model: "flash",
    status: 200, duration_ms: 800, ttft_ms: 120, timestamp: "2026-12-10T10:00:00.000Z",
    prompt: "private customer question", response: "private assistant answer",
    workspace_id: "tenant-secret", customer_email: "customer@example.com",
  });
  assert.deepEqual(Object.keys(row).sort(), [
    "created_at", "duration_ms", "model", "provider", "request_class", "request_id", "status", "ttft_ms",
  ].sort());
  assert.equal("prompt" in row, false);
  assert.equal("response" in row, false);
  assert.equal("workspace_id" in row, false);
  assert.equal("customer_email" in row, false);
  assert.equal(row.duration_ms, 800);
});
