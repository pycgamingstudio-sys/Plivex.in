import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNovaSemanticChunkRows,
  chunkNovaSemanticDocumentText,
  mergeNovaSemanticAndLexicalResults,
  normalizeNovaSemanticEmbedding,
} from "./assistant-semantic-document-knowledge.mjs";

test("chunks bounded OCR text with stable offsets and overlap", () => {
  const source = "a".repeat(2100);
  const chunks = chunkNovaSemanticDocumentText(source);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].characterStart, 0);
  assert.equal(chunks[0].characterEnd, 900);
  assert.equal(chunks[1].characterStart, 740);
  assert.equal(chunks[2].characterEnd, 2100);
});

test("empty and control-only document text does not create chunks", () => {
  assert.deepEqual(chunkNovaSemanticDocumentText("  "), []);
  assert.equal(chunkNovaSemanticDocumentText("\u0000\u0001").length, 0);
});

test("embedding validation requires exact dimensions, finite values and non-zero norm", () => {
  assert.equal(normalizeNovaSemanticEmbedding([1, 2], 2).length, 2);
  assert.equal(normalizeNovaSemanticEmbedding([0, 0], 2), null);
  assert.equal(normalizeNovaSemanticEmbedding([1, Number.NaN], 2), null);
  assert.equal(normalizeNovaSemanticEmbedding([1], 2), null);
});

test("semantic rows require complete workspace/source identity and valid vectors", () => {
  const chunks = [{ chunkIndex: 0, characterStart: 0, characterEnd: 4, content: "text" }];
  const valid = buildNovaSemanticChunkRows({
    chunks, embeddings: [[1, 0]], workspaceId: "workspace-a", createdBy: "user-a",
    sourceJobId: "job-a", sourceName: "invoice.pdf", embeddingModel: "gemini-embedding-001",
  });
  assert.equal(valid.length, 1);
  assert.equal(valid[0].workspace_id, "workspace-a");
  assert.equal(buildNovaSemanticChunkRows({ chunks, embeddings: [[1, 0]], workspaceId: "", createdBy: "u", sourceJobId: "j", embeddingModel: "m" }).length, 0);
  assert.equal(buildNovaSemanticChunkRows({ chunks, embeddings: [[0, 0]], workspaceId: "w", createdBy: "u", sourceJobId: "j", embeddingModel: "m" }).length, 0);
});

test("hybrid results prefer semantic hits, deduplicate chunks and stay bounded", () => {
  const semantic = [{ source_id: "doc-a", chunk_index: 0, content: "semantic", similarity: 0.9 }];
  const lexical = [
    { source_id: "doc-a", chunk_index: 0, snippet: "duplicate" },
    { source_id: "doc-b", chunk_index: 1, snippet: "lexical", character_start: 5 },
  ];
  const result = mergeNovaSemanticAndLexicalResults(semantic, lexical, { limit: 5 });
  assert.equal(result.length, 2);
  assert.equal(result[0].provenance, "gemini_embedding_vector");
  assert.equal(result[1].source_id, "doc-b");
});
