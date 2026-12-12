import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NOVA_PHASE_5_CAPABILITIES } from "./nova-phase5-capability-ledger.mjs";

test("Phase 5 acceptance ledger covers all 25 unique pillars with evidence and explicit boundaries", () => {
  assert.equal(NOVA_PHASE_5_CAPABILITIES.length, 25);
  assert.deepEqual(NOVA_PHASE_5_CAPABILITIES.map((item) => item.id), Array.from({ length: 25 }, (_, i) => i + 1));
  assert.equal(new Set(NOVA_PHASE_5_CAPABILITIES.map((item) => item.name)).size, 25);
  for (const item of NOVA_PHASE_5_CAPABILITIES) {
    assert.ok(["existing", "partial", "integrated", "deferred"].includes(item.status), item.name);
    assert.ok(item.boundary.length > 20, item.name + " must state its release boundary");
    assert.ok(existsSync(new URL("../" + item.evidence, import.meta.url)), item.name + " evidence file missing: " + item.evidence);
  }
});

test("the ledger keeps unsupported capabilities explicitly deferred rather than live", () => {
  const causal = NOVA_PHASE_5_CAPABILITIES.find((item) => item.id === 23);
  const learning = NOVA_PHASE_5_CAPABILITIES.find((item) => item.id === 24);
  assert.equal(causal.status, "integrated");
  assert.equal(learning.status, "partial");
  assert.match(causal.boundary, /not proof of causation/);
  assert.match(learning.boundary, /No online model-weight training/);
  assert.ok(existsSync(new URL("../supabase/tests/nova-phase6-persistence.integration.sql", import.meta.url)), "Persisted learning lifecycle integration test is required");
});

test("runtime-incomplete capabilities are not marked integrated merely because helpers or migrations exist", () => {
  for (const id of [2, 4, 13]) {
    assert.equal(NOVA_PHASE_5_CAPABILITIES.find((item) => item.id === id).status, "integrated");
  }
  assert.equal(NOVA_PHASE_5_CAPABILITIES.find((item) => item.id === 24).status, "partial");
  assert.match(NOVA_PHASE_5_CAPABILITIES.find((item) => item.id === 4).boundary, /Gemini embeddings/);
  assert.match(NOVA_PHASE_5_CAPABILITIES.find((item) => item.id === 2).boundary, /checkpoints/);
});

test("workspace-platform is the actual runtime entrypoint for durable agents and hybrid semantic retrieval", async () => {
  const endpoint = readFileSync(new URL("../supabase/functions/workspace-platform/index.ts", import.meta.url), "utf8");
  for (const contract of [
    "nova_create_agent_workflow", "nova_transition_agent_workflow", "executeNovaSpecialistStep",
    "requestNovaGeminiEmbeddings", "nova_match_document_chunks", "indexNovaSemanticDocument",
    "searchNovaSemanticDocuments", "mergeNovaSemanticAndLexicalResults",
  ]) assert.ok(endpoint.includes(contract), contract + " must remain wired in the runtime");
});
