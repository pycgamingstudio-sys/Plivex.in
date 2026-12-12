import test from "node:test";
import assert from "node:assert/strict";
import { NOVA_RETRIEVAL_DEFAULTS, selectNovaRetrievalRuntimeConfig } from "./assistant-learning-runtime.mjs";
import { NOVA_DEFAULT_RETRIEVAL_CONFIG } from "./assistant-learning-evaluator.mjs";

const active = { status: "active", rollout_percent: 100, config: { ...NOVA_RETRIEVAL_DEFAULTS, topK: 4 } };
const staged = { status: "staged", rollout_percent: 10, config: { ...NOVA_RETRIEVAL_DEFAULTS, topK: 7 } };

test("applies staged retrieval configuration only to its deterministic workspace cohort", () => {
  assert.equal(selectNovaRetrievalRuntimeConfig([staged, active], 5).topK, 7);
  assert.equal(selectNovaRetrievalRuntimeConfig([staged, active], 50).topK, 4);
});

test("uses the latest active configuration after a staged candidate is rolled back", () => {
  const rolledBack = { ...staged, status: "rolled_back", rollout_percent: 0 };
  assert.equal(selectNovaRetrievalRuntimeConfig([rolledBack, active], 5).topK, 4);
});

test("fails closed to safe defaults when configuration is malformed or absent", () => {
  assert.deepEqual(selectNovaRetrievalRuntimeConfig([], 20), NOVA_RETRIEVAL_DEFAULTS);
  assert.deepEqual(selectNovaRetrievalRuntimeConfig([{ status: "active", config: { topK: 100 } }], 20), NOVA_RETRIEVAL_DEFAULTS);
});

test("offline evaluator and runtime share the same safe baseline", () => {
  assert.deepEqual(NOVA_RETRIEVAL_DEFAULTS, NOVA_DEFAULT_RETRIEVAL_CONFIG);
});
