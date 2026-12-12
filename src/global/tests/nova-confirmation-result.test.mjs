import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNovaConfirmationResult } from "../../src/nova/confirmation-result.mjs";

test("uses the server reply field and reports a verified save as success", () => {
  const result = normalizeNovaConfirmationResult({
    ok: true,
    verified: true,
    reply: "Client saved and verified.",
  });
  assert.equal(result.ok, true);
  assert.equal(result.text, "Client saved and verified.");
});

test("does not report success when the server cannot verify the saved record", () => {
  const result = normalizeNovaConfirmationResult({
    ok: true,
    verified: false,
    reply: "The save was accepted, but the record could not be verified.",
  });
  assert.equal(result.ok, false);
  assert.equal(result.text, "The save was accepted, but the record could not be verified.");
});

test("does not lose a useful server error message", () => {
  const result = normalizeNovaConfirmationResult({ ok: false, error: "Workspace permission denied." });
  assert.equal(result.ok, false);
  assert.equal(result.text, "Workspace permission denied.");
});
