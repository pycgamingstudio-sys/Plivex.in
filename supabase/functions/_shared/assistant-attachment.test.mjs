import test from "node:test";
import assert from "node:assert/strict";
import { validateAssistantAttachment } from "./assistant-attachment.mjs";

const samples = [
  ["image/jpeg", "/9j/4AAQSkZJRgABAQ=="],
  ["image/png", "iVBORw0KGgoAAAANSUhEUg=="],
  ["image/webp", "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA=="],
  ["application/pdf", "JVBERi0xLjQK"],
];

test("accepts supported image and PDF MIME types only when their signatures match", () => {
  for (const [mimeType, data] of samples) {
    assert.deepEqual(validateAssistantAttachment({ mimeType, data }), { ok: true, mimeType, data });
  }
});

test("rejects mismatched and forged MIME declarations", () => {
  const png = samples.find(([type]) => type === "image/png")[1];
  const pdf = samples.find(([type]) => type === "application/pdf")[1];
  assert.equal(validateAssistantAttachment({ mimeType: "application/pdf", data: png }).ok, false);
  assert.equal(validateAssistantAttachment({ mimeType: "image/png", data: pdf }).ok, false);
  assert.equal(validateAssistantAttachment({ mimeType: "image/jpeg", data: "aGVsbG8=" }).ok, false);
});

test("rejects unsupported types and malformed or oversized base64", () => {
  assert.equal(validateAssistantAttachment({ mimeType: "text/html", data: "aGVsbG8=" }).ok, false);
  assert.equal(validateAssistantAttachment({ mimeType: "application/pdf", data: "not base64!" }).ok, false);
  assert.equal(validateAssistantAttachment({ mimeType: "application/pdf", data: "JVBERi0xLjQ=" + "A".repeat(5_600_001) }).ok, false);
});
