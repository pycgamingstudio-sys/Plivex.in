import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNovaConversationRecallContext,
  buildNovaConversationRecallQuery,
  isNovaConversationRecallRequest,
  rankNovaMemoryContext,
} from "./assistant-memory-retrieval.mjs";

test("detects explicit English conversation recall requests", () => {
  assert.equal(isNovaConversationRecallRequest("What did we discuss earlier about GST?"), true);
  assert.equal(isNovaConversationRecallRequest("Do you remember our previous chat about invoices?"), true);
});

test("detects Hindi and Hinglish conversation recall requests", () => {
  assert.equal(isNovaConversationRecallRequest("Humne pichli baar GST ke baare mein kya baat ki thi?"), true);
  assert.equal(isNovaConversationRecallRequest("Pehle maine tumhe kya bataya tha?"), true);
});

test("does not run recall for ordinary questions or greetings", () => {
  assert.equal(isNovaConversationRecallRequest("Explain GST input tax credit."), false);
  assert.equal(isNovaConversationRecallRequest("Namaste, kaise ho?"), false);
});

test("removes recall wording while preserving the topic query", () => {
  assert.match(buildNovaConversationRecallQuery("What did we discuss earlier about GST registration?"), /GST registration/i);
  assert.match(buildNovaConversationRecallQuery("Humne pichli baar GST ke baare mein kya baat ki thi?"), /GST/i);
});

test("normalizes, deduplicates, bounds and excludes the current turn from recall context", () => {
  const rows = [
    { message_id: "current", conversation_id: "c1", title: "Current", snippet: "What did we discuss about GST?", message_created_at: "2026-12-09T10:00:00Z" },
    { message_id: "old-1", conversation_id: "c2", title: "GST planning", snippet: "We discussed GST registration and invoice treatment.", message_created_at: "2026-11-01T10:00:00Z" },
    { message_id: "old-1", conversation_id: "c2", title: "Duplicate", snippet: "duplicate", message_created_at: "2026-11-01T10:00:00Z" },
    { message_id: "old-2", conversation_id: "c3", title: "Tax notes", snippet: "Input tax credit was another topic.", message_created_at: "not-a-date" },
  ];
  const result = buildNovaConversationRecallContext(rows, { limit: 2, excludeText: "What did we discuss about GST?" });
  assert.equal(result.length, 2);
  assert.deepEqual(result.map((item) => item.source_id), ["old-1", "old-2"]);
  assert.equal(result[0].conversation_title, "GST planning");
  assert.equal(result[1].created_at, null);
});

test("treats retrieved snippets as bounded plain text", () => {
  const result = buildNovaConversationRecallContext([{
    message_id: "m1",
    conversation_id: "c1",
    title: "A".repeat(300),
    snippet: "  prior\n  note " + "x".repeat(400),
    message_created_at: "2026-12-01T00:00:00Z",
  }]);
  assert.equal(result[0].conversation_title.length, 120);
  assert.equal(result[0].snippet.length, 240);
  assert.doesNotMatch(result[0].snippet, /\n/);
});

test("ranks saved memories by current-topic relevance before recency", () => {
  const result = rankNovaMemoryContext([
    { id: "new", scope: "personal", memory_type: "preference", content: "Prefers concise weekly summaries.", updated_at: "2026-12-09T10:00:00Z" },
    { id: "relevant", scope: "workspace", memory_type: "business_context", content: "GST registration is active for the business.", updated_at: "2026-11-01T10:00:00Z" },
  ], "What did we discuss about GST registration?");
  assert.equal(result[0].content, "GST registration is active for the business.");
});

test("bounds saved memory context and ignores invalid scopes and duplicate IDs", () => {
  const result = rankNovaMemoryContext([
    { id: "a", scope: "personal", content: "First fact", updated_at: "2026-12-01T00:00:00Z" },
    { id: "a", scope: "workspace", content: "Duplicate fact", updated_at: "2026-12-02T00:00:00Z" },
    { id: "b", scope: "untrusted", content: "Invalid scope" },
    { id: "c", scope: "project", content: "Project fact" },
  ], "", { limit: 2 });
  assert.deepEqual(result.map((item) => item.content), ["First fact", "Project fact"]);
});

test("falls back to most recently updated saved memories when query has no useful terms", () => {
  const result = rankNovaMemoryContext([
    { id: "old", scope: "personal", content: "Older fact", updated_at: "2026-01-01T00:00:00Z" },
    { id: "new", scope: "personal", content: "Newer fact", updated_at: "2026-12-01T00:00:00Z" },
  ], "kya hai please");
  assert.equal(result[0].content, "Newer fact");
});
