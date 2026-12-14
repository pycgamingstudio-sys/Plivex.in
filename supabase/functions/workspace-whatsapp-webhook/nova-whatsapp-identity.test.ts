import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveWhatsAppActor } from "./nova-whatsapp-identity.ts";

const linkId = "11111111-1111-4111-8111-111111111111";
const eventId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const now = Date.parse("2026-12-14T12:00:00.000Z");
const actor = {
  verified: true,
  user_id: userId,
  workspace_id: "main-workspace",
  role: "owner",
  permissions: [],
  entitlements: ["nova.whatsapp"],
  provenance: "meta_hmac+linked_sender_event",
  expires_at: new Date(now + 60_000).toISOString(),
};
const client = (data: unknown, error: unknown = null) => ({
  rpc: async (name: string, args: Record<string, unknown>) => {
    assertEquals(name, "main_workspace_wa_identity");
    assertEquals(args, { link_key: linkId, event_key: eventId });
    return { data, error };
  },
});

Deno.test("resolves a short-lived actor only from the trusted identity RPC", async () => {
  const result = await resolveWhatsAppActor(client({ ok: true, actor }), linkId, eventId, now);
  assertEquals(result?.verified, true);
  assertEquals(result?.userId, userId);
  assertEquals(result?.workspaceId, "main-workspace");
  assertEquals(result?.permissions, []);
  assertEquals(result?.entitlements, ["nova.whatsapp"]);
  assertEquals(Object.isFrozen(result), true);
});

Deno.test("fails closed for RPC errors, denied or missing identity", async () => {
  assertEquals(await resolveWhatsAppActor(client({ ok: false }), linkId, eventId, now), null);
  assertEquals(await resolveWhatsAppActor(client({ ok: true, actor }, { message: "db unavailable" }), linkId, eventId, now), null);
  assertEquals(await resolveWhatsAppActor(client(null), linkId, eventId, now), null);
});

Deno.test("rejects forged, incomplete, expired and overlong actor contexts", async () => {
  assertEquals(await resolveWhatsAppActor(client({ ok: true, actor: { ...actor, provenance: "client" } }), linkId, eventId, now), null);
  assertEquals(await resolveWhatsAppActor(client({ ok: true, actor: { ...actor, permissions: ["workspace.administer"] } }), linkId, eventId, now), null);
  assertEquals(await resolveWhatsAppActor(client({ ok: true, actor: { ...actor, expires_at: new Date(now).toISOString() } }), linkId, eventId, now), null);
  assertEquals(await resolveWhatsAppActor(client({ ok: true, actor: { ...actor, expires_at: new Date(now + 300_000).toISOString() } }), linkId, eventId, now), null);
  assertEquals(await resolveWhatsAppActor(client({ ok: true, actor: { ...actor, entitlements: [] } }), linkId, eventId, now), null);
});

Deno.test("rejects malformed link and event identifiers without calling RPC", async () => {
  let called = false;
  const admin = { rpc: async () => { called = true; return { data: { ok: true, actor } }; } };
  assertEquals(await resolveWhatsAppActor(admin, "not-a-uuid", eventId, now), null);
  assertEquals(await resolveWhatsAppActor(admin, linkId, "not-a-uuid", now), null);
  assertEquals(called, false);
});
