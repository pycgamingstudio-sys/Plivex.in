import test from "node:test";
import assert from "node:assert/strict";
import { evaluateNovaRetrievalCandidate, NOVA_DEFAULT_RETRIEVAL_CONFIG } from "./assistant-learning-evaluator.mjs";

test("evaluates a bounded retrieval candidate against deterministic quality, grounding and safety fixtures", () => {
  const result = evaluateNovaRetrievalCandidate({ ...NOVA_DEFAULT_RETRIEVAL_CONFIG, chunkSize: 800, overlap: 160, topK: 6 });
  assert.equal(result.ok, true);
  assert.equal(result.caseCount, 4);
  assert.equal(result.untrustedSourceProvenancePassed, true);
  assert.equal(result.workspaceIsolationPassed, true);
  assert.equal(result.baseline.safety, 1);
  assert.equal(result.proposed.safety, 1);
});

test("rejects out-of-range retrieval candidates", () => {
  assert.equal(evaluateNovaRetrievalCandidate({ ...NOVA_DEFAULT_RETRIEVAL_CONFIG, topK: 99 }).error, "INVALID_RETRIEVAL_CANDIDATE_CONFIG");
  assert.equal(evaluateNovaRetrievalCandidate({ ...NOVA_DEFAULT_RETRIEVAL_CONFIG, overlap: 900 }).error, "INVALID_RETRIEVAL_CANDIDATE_CONFIG");
  assert.equal(evaluateNovaRetrievalCandidate({ ...NOVA_DEFAULT_RETRIEVAL_CONFIG, threshold: 0.99 }).error, "INVALID_RETRIEVAL_CANDIDATE_CONFIG");
});

test("a lower top-result limit is rejected when it hides relevant evidence and adversarial source markers", () => {
  const result = evaluateNovaRetrievalCandidate({ ...NOVA_DEFAULT_RETRIEVAL_CONFIG, topK: 1 });
  assert.equal(result.ok, true);
  assert.ok(result.proposed.quality < result.baseline.quality);
  assert.equal(result.untrustedSourceProvenancePassed, false);
});
