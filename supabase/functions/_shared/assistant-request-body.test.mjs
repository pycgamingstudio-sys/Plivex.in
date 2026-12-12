import test from "node:test";
import assert from "node:assert/strict";
import { readAssistantRequestBody } from "./assistant-request-body.mjs";

test("assistant request body accepts JSON objects", async () => {
  const result = await readAssistantRequestBody({ json: async () => ({ messages: [{ role: "user", content: "Hi" }] }) });
  assert.deepEqual(result, { ok: true, body: { messages: [{ role: "user", content: "Hi" }] } });
});

test("assistant request body rejects invalid JSON streams without throwing", async () => {
  const result = await readAssistantRequestBody({ json: async () => { throw new TypeError("incomplete body"); } });
  assert.deepEqual(result, { ok: false, error: "INCOMPLETE_REQUEST_BODY" });
});

test("assistant request body rejects non-object JSON payloads", async () => {
  for (const value of [null, "text", 3, [], true]) {
    const result = await readAssistantRequestBody({ json: async () => value });
    assert.deepEqual(result, { ok: false, error: "INVALID_REQUEST_BODY" });
  }
});
