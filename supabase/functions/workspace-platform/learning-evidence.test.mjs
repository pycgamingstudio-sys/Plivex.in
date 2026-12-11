import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [endpoint, migration] = await Promise.all([
  readFile(new URL("./index.ts", import.meta.url), "utf8"),
  readFile(new URL("../../migrations/20261211143000_nova_learning_evidence_collection.sql", import.meta.url), "utf8"),
]);

test("learning evidence collection is owner-only and bounded to recent windows", () => {
  const start = endpoint.indexOf("async function collectNovaLearningEvidence");
  const end = endpoint.indexOf("\n}\n", start) + 2;
  const handler = endpoint.slice(start, end);
  assert.match(handler, /OWNER_AUTH_USER_ID/);
  assert.match(handler, /ctx\.user\.id/);
  assert.match(handler, /7 \* 86400000/);
  assert.match(handler, /90 \* 86400000/);
  assert.match(handler, /nova_collect_learning_evidence/);
  assert.match(migration, /having count\(\*\) >= 5/);
  assert.match(migration, /do update set sample_count = excluded\.sample_count/);
  assert.match(migration, /revoke all on function public\.nova_collect_learning_evidence/);
  assert.match(migration, /to service_role/);
});

test("learning evidence aggregation never selects message content or workspace identifiers", () => {
  assert.doesNotMatch(migration, /select[^;]*(?:content|message_id|workspace_id)/is);
  assert.match(migration, /group by f\.feedback, coalesce\(f\.reason_code, 'none'\)/);
});
