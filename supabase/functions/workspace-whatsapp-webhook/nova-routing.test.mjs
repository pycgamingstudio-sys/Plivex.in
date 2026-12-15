import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readWhatsAppTextEnvelope } from "../_shared/nova-whatsapp.mjs";

const migration = await readFile(
  new URL("../../migrations/20261214123000_nova_whatsapp_linked_message_routing.sql", import.meta.url),
  "utf8",
);

test("the original Hello LINK code message is recognized as a link attempt", () => {
  const result = readWhatsAppTextEnvelope({ type: "text", text: { body: "Hello LINK ABCD2345" } });
  assert.equal(result.linkAttempt, true);
  assert.equal(result.code, "ABCD2345");
});

test("ordinary Hello is recognized by the existing link handshake parser", () => {
  const result = readWhatsAppTextEnvelope({ type: "text", text: { body: "Hello" } });
  assert.equal(result.linkAttempt, true);
  assert.equal(result.code, "");
});

test("a linked sender bypasses the link-review path for ordinary repeated messages", () => {
  assert.match(migration, /if operation = 'link' and \([\s\S]*?not exists \([\s\S]*?l\.state = 'linked'[\s\S]*?l\.expires_at > now\(\)[\s\S]*?main_workspace_wa_entitled\(l\.workspace_id\)/i);
  assert.match(migration, /select \*\s+into row_link\s+from public\.nova_wa_links\s+where sender_hash = sender\s+and state = 'linked'/i);
});

test("a different still-valid pending code is still sent to link review", () => {
  assert.match(migration, /or exists \([\s\S]*?from public\.nova_wa_links pending[\s\S]*?pending\.code_hash = digest[\s\S]*?pending\.state = 'waiting'[\s\S]*?pending\.expires_at > now\(\)/i);
});

test("the linked-sender bypass retains membership and entitlement checks", () => {
  assert.match(migration, /m\.status = 'active'/i);
  assert.match(migration, /main_workspace_wa_entitled\(l\.workspace_id\)/i);
  assert.match(migration, /not public\.main_workspace_wa_entitled\(row_link\.workspace_id\)/i);
});

test("the linked-message path retains daily event and media quotas", () => {
  assert.match(migration, /used < 60/);
  assert.match(migration, /media_used < 8/);
  assert.match(migration, /kind = case[\s\S]*?quota_denied[\s\S]*?accepted/i);
});
