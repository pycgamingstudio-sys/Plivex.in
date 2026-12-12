const clean = (value, max = 1200) => typeof value === "string"
  ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
  : "";

const STOP_WORDS = new Set([
  "the","and","for","with","from","this","that","what","when","where","which","who","how",
  "did","does","do","we","you","i","me","my","our","your","about","please","tell","show",
  "can","could","would","should","document","documents","file","files","pdf","uploaded",
  "attachment","attachments","search","find","look","read","check","summarize","summary",
  "mein","me","kya","kaise","kab","kahan","mujhe","mere","mera","meri","hamare","humare",
  "batao","bata","dikhao","dhundo","dhoondo","padho","likha","hai","hain","tha","thi",
]);

export function getNovaDocumentSearchTerms(value, limit = 8) {
  const terms = clean(value, 1200).toLocaleLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
  return [...new Set(terms.filter((term) => !STOP_WORDS.has(term)))].slice(0, Math.max(1, Math.min(12, Number(limit) || 8)));
}

export function isNovaDocumentKnowledgeRequest(value) {
  const text = clean(value, 1200).toLocaleLowerCase();
  if (!text) return false;
  const documentMention = /\b(document|documents|pdf|file|files|attachment|attachments|uploaded|scan|receipt|contract|agreement|policy|statement)\b/.test(text);
  const retrievalIntent = /\b(search|find|look(?:\s+up)?|read|check|summari[sz]e|compare|according to|based on|what does|what is written|what\s+.{0,35}\s+say|show|tell me)\b/.test(text);
  const hindiIntent = /(?:document|pdf|file|receipt|invoice|contract|agreement).{0,55}(?:mein|me|se|ka|ki|ke).{0,45}(?:kya|bata|dikha|dhund|dhoond|likha|padho|search|check)|(?:mere|hamare|humare).{0,30}(?:document|file|pdf|receipt|contract).{0,45}(?:mein|me|se)/.test(text);
  const invoiceDocumentIntent = /(?:uploaded|scanned|attached|pdf|file|document).{0,35}invoice|invoice.{0,35}(?:pdf|file|document|scan|uploaded|attached)/.test(text);
  return (documentMention && retrievalIntent) || hindiIntent || invoiceDocumentIntent;
}

export function buildNovaDocumentKnowledgeQuery(value) {
  return clean(value, 1200).slice(0, 300);
}

export function rankNovaDocumentKnowledgeRows(rows, query, { limit = 5 } = {}) {
  if (!Array.isArray(rows)) return [];
  const terms = getNovaDocumentSearchTerms(query);
  if (!terms.length) return [];
  const maxItems = Math.max(1, Math.min(10, Number(limit) || 5));
  const seen = new Set();
  const ranked = [];

  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const id = clean(row.id, 80);
    const data = row.extracted_data && typeof row.extracted_data === "object" ? row.extracted_data : {};
    if (!id || seen.has(id) || data.knowledge_enabled !== true) continue;
    const documentText = clean(data.document_text, 12000);
    if (!documentText) continue;
    seen.add(id);
    const chunkSize = 900;
    const overlap = 180;
    let bestChunk = null;
    for (let start = 0, chunkIndex = 0; start < documentText.length; start += chunkSize - overlap, chunkIndex += 1) {
      const chunk = documentText.slice(start, start + chunkSize);
      const searchable = chunk.toLocaleLowerCase();
      const matched = terms.filter((term) => searchable.includes(term));
      if (!matched.length) continue;
      const score = matched.reduce((sum, term) => sum + (searchable.split(term).length - 1), 0) * 2 + matched.length;
      if (!bestChunk || score > bestChunk.score) {
        bestChunk = { score, chunkIndex, start, end: Math.min(documentText.length, start + chunkSize), snippet: clean(chunk, chunkSize) };
      }
      if (start + chunkSize >= documentText.length) break;
    }
    if (!bestChunk) continue;
    const { score, chunkIndex, start, end, snippet } = bestChunk;
    const createdAt = Date.parse(row.created_at || "");
    ranked.push({
      source_id: id,
      source_ref: "DOC-" + id.toUpperCase(),
      chunk_ref: "DOC-" + id.toUpperCase() + "#chunk-" + String(chunkIndex + 1).padStart(3, "0"),
      chunk_index: chunkIndex,
      character_start: start,
      character_end: end,
      provenance: "normalized_ocr_text_character_range",
      document_name: clean(data.source_name, 120) || "Uploaded document",
      document_type: clean(row.document_type, 40) || "other",
      document_number: clean(data.document_number, 100) || null,
      document_date: clean(data.document_date, 20) || null,
      supplier_name: clean(data.supplier_name, 200) || null,
      created_at: Number.isFinite(createdAt) ? new Date(createdAt).toISOString() : null,
      snippet,
      score,
    });
  }

  ranked.sort((a, b) => b.score - a.score || (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0));
  return ranked.slice(0, maxItems).map(({ score, ...item }) => item);
}
