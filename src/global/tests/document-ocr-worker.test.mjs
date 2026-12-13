import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [migration, endpoint] = await Promise.all([
  read("../../../supabase/migrations/20261128095056_document_ocr_worker_lifecycle.sql"),
  read("../../../supabase/functions/workspace-platform/index.ts"),
]);

test("OCR queue migration enforces bounded retries and recovers stale leases", () => {
  assert.match(migration, /attempt_count integer not null default 0/);
  assert.match(migration, /max_attempts integer not null default 3/);
  assert.match(migration, /max_attempts between 1 and 10/);
  assert.match(migration, /for update skip locked/i);
  assert.match(migration, /locked_at < now\(\) - interval '15 minutes'/);
});

test("OCR worker RPCs are service-role-only and validate state transitions", () => {
  for (const fn of ["claim_document_ocr_job", "claim_document_ocr_jobs", "complete_document_ocr_job", "fail_document_ocr_job"]) {
    assert.match(migration, new RegExp("revoke all on function public\\." + fn + "\\("));
    assert.match(migration, new RegExp("grant execute on function public\\." + fn + "\\("));
  }
  assert.equal((migration.match(/auth\.jwt\(\) ->> 'role'/g) || []).length, 4);
  assert.doesNotMatch(migration, /auth\.role\(\)/);
  assert.match(migration, /status = 'processing'/);
  assert.match(migration, /status = 'completed'/);
  assert.match(migration, /status = case when attempt_count >= max_attempts then 'failed' else 'queued' end/);
});

test("OCR upload validates provider configuration before storage and creates a queued job", () => {
  const start = endpoint.indexOf("async function processOcr");
  const end = endpoint.indexOf("async function whatsappSend", start);
  const ocr = endpoint.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(ocr, /if \(!apiKey\) throw new Error\("OCR_PROVIDER_NOT_CONFIGURED"\)/);
  assert.match(ocr, /status: "queued"/);
  assert.match(ocr, /claim_document_ocr_job/);
  assert.match(ocr, /complete_document_ocr_job/);
  assert.match(ocr, /requiresHumanReview: true/);
});

test("OCR provider attempts are bounded, timed out, and failures update the job lifecycle", () => {
  const start = endpoint.indexOf("async function processOcr");
  const end = endpoint.indexOf("async function whatsappSend", start);
  const ocr = endpoint.slice(start, end);
  assert.match(ocr, /attempt < 3/);
  assert.match(ocr, /AbortSignal\.timeout\(45000\)/);
  assert.match(ocr, /fail_document_ocr_job/);
  assert.match(ocr, /OCR_RETRY_CLAIM_FAILED/);
});

test("Main Workspace MCP read tools enforce scopes, workspace isolation and bounded limits", () => {
  const start = endpoint.indexOf("const mcpLists");
  const end = endpoint.indexOf('if (name === "business_insights")', start);
  const mcp = endpoint.slice(start, end);
  for (const tool of ["list_expenses", "list_leads", "list_low_stock"]) assert.ok(mcp.includes(tool));
  assert.match(mcp, /key\.scopes\.includes\(listTool\.scope\)/);
  assert.match(mcp, /readPublicApiPage\(admin, listTool\.table, listTool\.fields, key\.workspace_id, limit, cursor\)/);
  assert.match(endpoint, /\.eq\("workspace_id", workspaceId\)/);
  assert.match(mcp, /parsePublicApiLimit\(args\.limit\)/);
  assert.match(mcp, /decodePublicApiCursor\(args\.cursor\)/);
  assert.match(mcp, /Number\(x\.quantity\)<=Number\(x\.low_stock\)/);
});

test("OCR extraction validates untrusted fields and flags inconsistent totals for human review", async () => {
  const { validateOcrExtraction } = await import("../../../supabase/functions/workspace-platform/ocr-validation.mjs");
  const result = validateOcrExtraction({
    document_type: "invoice", supplier_name: "Supplier", document_date: "2026-02-30",
    due_date: "2026-03-15", currency: "inr", subtotal: "100", tax_total: 18, total: 125,
    line_items: [{ description: "Item", quantity: "2", unit_price: "50", tax_rate: 18, line_total: 100 }],
    confidence: 1.4,
  });
  assert.equal(result.document_date, null);
  assert.equal(result.currency, "INR");
  assert.equal(result.subtotal, 100);
  assert.equal(result.confidence, null);
  assert.ok(result.review_notes.some((note) => note.includes("invalid")));
  assert.ok(result.review_notes.some((note) => note.includes("does not match")));
});

test("OCR extraction rejects non-object payloads and bounds oversized line-item arrays", async () => {
  const { validateOcrExtraction } = await import("../../../supabase/functions/workspace-platform/ocr-validation.mjs");
  assert.throws(() => validateOcrExtraction([]), /OCR_INVALID_RESPONSE/);
  assert.throws(() => validateOcrExtraction({ line_items: Array(201).fill({}) }), /OCR_INVALID_RESPONSE/);
});

test("OCR extraction preserves missing values as null and marks unsupported document types", async () => {
  const { validateOcrExtraction } = await import("../../../supabase/functions/workspace-platform/ocr-validation.mjs");
  const result = validateOcrExtraction({ document_type: "bank_statement", total: "NaN", currency: "US" });
  assert.equal(result.document_type, "other");
  assert.equal(result.total, null);
  assert.equal(result.supplier_name, null);
  assert.ok(result.review_notes.length >= 3);
});


test("OCR extraction retains bounded plain document text for explicit knowledge indexing", async () => {
  const { validateOcrExtraction } = await import("../../../supabase/functions/workspace-platform/ocr-validation.mjs");
  const result = validateOcrExtraction({ document_text: "  Invoice\r\nGST number: 27ABCDE1234F1Z5\u0000  " });
  assert.equal(result.document_text, "Invoice\nGST number: 27ABCDE1234F1Z5");
  assert.equal(validateOcrExtraction({ document_text: "x".repeat(13000) }).document_text.length, 12000);
  assert.equal(validateOcrExtraction({ document_text: 123 }).document_text, null);
});


test("Nova document indexing is explicit opt-in and retrieval stays creator/workspace scoped", () => {
  const start = endpoint.indexOf("async function processOcr");
  const end = endpoint.indexOf("async function whatsappSend", start);
  const ocr = endpoint.slice(start, end);
  const searchStart = endpoint.indexOf("async function searchOcrKnowledge");
  const searchEnd = endpoint.indexOf("async function whatsappSend", searchStart);
  const search = endpoint.slice(searchStart, searchEnd);
  assert.match(ocr, /document_text/);
  assert.match(ocr, /source_name: body\.knowledgeEnabled === true \? \(sourceName \|\| "Uploaded document"\) : null/);
  assert.match(ocr, /knowledge_enabled: body\.knowledgeEnabled === true && Boolean\(validated\.document_text\)/);
  assert.match(ocr, /document_text: body\.knowledgeEnabled === true \? validated\.document_text : null/);
  assert.match(search, /\.eq\("created_by", ctx\.user\.id\)/);
  assert.match(search, /\.contains\("extracted_data", \{ knowledge_enabled: true \}\)/);
  assert.match(search, /rankNovaDocumentKnowledgeRows/);
  const unindexStart = endpoint.indexOf("async function unindexOcrKnowledge");
  const unindexEnd = endpoint.indexOf("async function whatsappSend", unindexStart);
  const unindex = endpoint.slice(unindexStart, unindexEnd);
  assert.match(unindex, /rpc\("nova_unindex_document_knowledge"/);
  assert.match(unindex, /p_workspace_id: ctx\.workspaceId/);
  assert.match(unindex, /p_created_by: ctx\.user\.id/);
  assert.match(unindex, /p_source_job_id: jobId/);
  assert.match(search, /\.eq\("workspace_id", ctx\.workspaceId\)/);
});
