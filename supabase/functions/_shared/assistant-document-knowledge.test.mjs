import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNovaDocumentKnowledgeQuery,
  getNovaDocumentSearchTerms,
  isNovaDocumentKnowledgeRequest,
  rankNovaDocumentKnowledgeRows,
} from "./assistant-document-knowledge.mjs";

test("detects explicit English document lookup requests without matching ordinary business questions", () => {
  assert.equal(isNovaDocumentKnowledgeRequest("Search my uploaded PDF for the GST registration number."), true);
  assert.equal(isNovaDocumentKnowledgeRequest("What does the contract say about payment terms?"), true);
  assert.equal(isNovaDocumentKnowledgeRequest("How much GST did I pay this month?"), false);
  assert.equal(isNovaDocumentKnowledgeRequest("Show my invoices."), false);
});

test("detects Hindi and Hinglish document lookup requests", () => {
  assert.equal(isNovaDocumentKnowledgeRequest("Mere uploaded document mein GST number kya likha hai?"), true);
  assert.equal(isNovaDocumentKnowledgeRequest("PDF mein payment terms dhundo."), true);
});

test("preserves the user's bounded search query and removes generic search terms for matching", () => {
  assert.equal(buildNovaDocumentKnowledgeQuery("Search my uploaded PDF for GST registration"), "Search my uploaded PDF for GST registration");
  assert.deepEqual(getNovaDocumentSearchTerms("Search my uploaded PDF for GST registration"), ["gst", "registration"]);
});

test("ranks only explicitly indexed documents and returns traceable bounded source snippets", () => {
  const rows = [
    { id: "12345678-aaaa", document_type: "invoice", created_at: "2026-12-01T00:00:00Z", extracted_data: {
      knowledge_enabled: true, source_name: "Vendor invoice.pdf", document_number: "INV-45",
      document_date: "2026-11-28", supplier_name: "Vendor Ltd",
      document_text: "Invoice INV-45. GST registration number is 27ABCDE1234F1Z5. Payment is due within 30 days.",
    } },
    { id: "87654321-bbbb", document_type: "receipt", created_at: "2026-12-02T00:00:00Z", extracted_data: {
      knowledge_enabled: false, source_name: "Private receipt.pdf", document_text: "GST registration number 27ABCDE1234F1Z5.",
    } },
    { id: "aaaaaaaa-cccc", document_type: "other", created_at: "2026-12-03T00:00:00Z", extracted_data: {
      knowledge_enabled: true, source_name: "Unrelated note.pdf", document_text: "Meeting notes and delivery schedule.",
    } },
  ];
  const result = rankNovaDocumentKnowledgeRows(rows, "GST registration number");
  assert.equal(result.length, 1);
  assert.equal(result[0].source_ref, "DOC-12345678-AAAA");
  assert.equal(result[0].document_name, "Vendor invoice.pdf");
  assert.match(result[0].snippet, /27ABCDE1234F1Z5/);
  assert.equal(result[0].document_number, "INV-45");
});

test("deduplicates source IDs, bounds results and sanitizes extracted text", () => {
  const row = { id: "abcdef12-aaaa", document_type: "other", extracted_data: {
    knowledge_enabled: true, source_name: " Notes\n.pdf ", document_text: "GST\u0000 registration\nnumber 12345.",
  } };
  const result = rankNovaDocumentKnowledgeRows([row, row, { ...row, id: "fedcba98-bbbb" }], "GST registration number", { limit: 1 });
  assert.equal(result.length, 1);
  assert.equal(result[0].document_name, "Notes .pdf");
  assert.doesNotMatch(result[0].snippet, /[\u0000-\u001f]/);
});

test("returns no results when query has no meaningful searchable terms", () => {
  assert.deepEqual(rankNovaDocumentKnowledgeRows([], "search my uploaded PDF"), []);
});

test("retrieves the matching OCR chunk with normalized-text provenance", () => {
  const documentText = "General introduction. ".repeat(90)
    + "Special payment clause: settlement is due within 45 calendar days after acceptance.";
  const result = rankNovaDocumentKnowledgeRows([{
    id: "chunk-test-01",
    document_type: "contract",
    extracted_data: { knowledge_enabled: true, source_name: "Service contract", document_text: documentText },
  }], "settlement due 45 calendar days");
  assert.equal(result.length, 1);
  assert.match(result[0].snippet, /settlement is due within 45 calendar days/);
  assert.match(result[0].chunk_ref, /^DOC-CHUNK-TEST-01#chunk-\\d{3}$/);
  assert.ok(result[0].character_start > 0);
  assert.ok(result[0].character_end > result[0].character_start);
  assert.equal(result[0].provenance, "normalized_ocr_text_character_range");
});
