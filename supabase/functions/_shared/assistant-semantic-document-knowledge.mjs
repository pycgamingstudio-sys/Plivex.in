export const NOVA_SEMANTIC_EMBEDDING_DIMENSIONS = 768;
const MAX_DOCUMENT_TEXT = 12000;
const CHUNK_SIZE = 900;
const CHUNK_OVERLAP = 180;

const clean = (value, max = MAX_DOCUMENT_TEXT) => typeof value === "string"
  ? value.replace(/[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]/g, " ").replace(/\\s+/g, " ").trim().slice(0, max)
  : "";

export function chunkNovaSemanticDocumentText(value, { chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP } = {}) {
  const text = clean(value);
  const size = Math.max(200, Math.min(1200, Number(chunkSize) || CHUNK_SIZE));
  const shared = Math.max(0, Math.min(size - 1, Number(overlap) || 0));
  if (!text.trim()) return [];
  const chunks = [];
  for (let start = 0, chunkIndex = 0; start < text.length; start += size - shared, chunkIndex += 1) {
    const content = text.slice(start, start + size).trim();
    if (content) {
      const leading = text.slice(start, start + size).indexOf(content);
      chunks.push({
        chunkIndex,
        characterStart: start + Math.max(0, leading),
        characterEnd: start + Math.max(0, leading) + content.length,
        content,
      });
    }
    if (start + size >= text.length) break;
  }
  return chunks.slice(0, 20);
}

export function normalizeNovaSemanticEmbedding(value, dimensions = NOVA_SEMANTIC_EMBEDDING_DIMENSIONS) {
  if (!Array.isArray(value) || value.length !== dimensions) return null;
  if (!value.every((item) => typeof item === "number" && Number.isFinite(item))) return null;
  const norm = Math.sqrt(value.reduce((sum, item) => sum + item * item, 0));
  return norm > 0 ? value : null;
}

export function buildNovaSemanticChunkRows({ chunks, embeddings, workspaceId, createdBy, sourceJobId, sourceName, embeddingModel }) {
  if (!Array.isArray(chunks) || !Array.isArray(embeddings) || chunks.length === 0 || chunks.length !== embeddings.length) return [];
  if (![workspaceId, createdBy, sourceJobId, embeddingModel].every((value) => typeof value === "string" && value.trim())) return [];
  return chunks.flatMap((chunk, index) => {
    const embedding = normalizeNovaSemanticEmbedding(embeddings[index]);
    if (!embedding || typeof chunk?.content !== "string" || !chunk.content.trim()) return [];
    return [{
      workspace_id: workspaceId,
      created_by: createdBy,
      source_job_id: sourceJobId,
      chunk_index: chunk.chunkIndex,
      character_start: chunk.characterStart,
      character_end: chunk.characterEnd,
      content: chunk.content,
      source_name: clean(sourceName, 120) || "Uploaded document",
      embedding_model: embeddingModel,
      embedding,
    }];
  });
}

export function mergeNovaSemanticAndLexicalResults(semanticRows, lexicalRows, { limit = 5 } = {}) {
  const maximum = Math.max(1, Math.min(10, Number(limit) || 5));
  const merged = [];
  const seen = new Set();
  const add = (item, source) => {
    if (!item || typeof item !== "object") return;
    const sourceId = String(item.source_id || "").trim();
    const chunkIndex = Number(item.chunk_index);
    if (!sourceId || !Number.isInteger(chunkIndex) || chunkIndex < 0) return;
    const key = sourceId + ":" + chunkIndex;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push({
      source_id: sourceId,
      source_ref: "DOC-" + sourceId.toUpperCase(),
      chunk_ref: "DOC-" + sourceId.toUpperCase() + "#chunk-" + String(chunkIndex + 1).padStart(3, "0"),
      chunk_index: chunkIndex,
      character_start: Number(item.character_start) || 0,
      character_end: Number(item.character_end) || 0,
      provenance: source === "semantic" ? "gemini_embedding_vector" : item.provenance || "normalized_ocr_text_character_range",
      document_name: clean(item.source_name || item.document_name, 120) || "Uploaded document",
      document_type: clean(item.document_type, 40) || "other",
      created_at: item.created_at || null,
      snippet: clean(item.content || item.snippet, CHUNK_SIZE),
      ...(source === "semantic" ? { similarity: Number(item.similarity) || 0 } : {}),
    });
  };
  for (const row of Array.isArray(semanticRows) ? semanticRows : []) add(row, "semantic");
  for (const row of Array.isArray(lexicalRows) ? lexicalRows : []) add(row, "lexical");
  return merged.slice(0, maximum);
}
