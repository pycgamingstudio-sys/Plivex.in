import { assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleWebhook } from "./handler.ts";

Deno.test("Meta webhook checks signatures, retries recorded replies, and keeps delivery receipts active while Nova is paused", async () => {
  const env = {
    NOVA_WHATSAPP_ENABLED: "true", WHATSAPP_VERIFY_TOKEN: "fixture-verify-token", WHATSAPP_APP_SECRET: "fixture-signing-key",
    WHATSAPP_ACCESS_TOKEN: "fixture-access-token", WHATSAPP_PHONE_NUMBER_ID: "test-phone-id",
    WHATSAPP_BUSINESS_ACCOUNT_ID: "test-account", SUPABASE_URL: "http://localhost:54321", SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role",
  };
  const originalEnv = Object.keys(env).map(key => [key, Deno.env.get(key)] as const);
  const realFetch = globalThis.fetch;
  const providerAttempts: any[] = [];
  const statuses: Record<string, unknown>[] = [];
  const events = new Map<string, { content?: object; sent?: boolean }>();
  const linkResults = ["confirm_in_app", "invalid_link", "invalid_link", "invalid_link", "invalid_link", "unknown"];
  let busyOnce = true;
  let registered = 0;
  const connect = (() => ({
    rpc(name: string, args: any) {
      const found = events.get(args.event_key);
      if (name === "main_workspace_wa_receive") {
        if (found) return { data: null };
        registered++;
        events.set(args.event_key, {});
        const kind = linkResults.shift();
        if (registered === 2) assertEquals(args.digest, null);
        if (registered === 4 || registered === 5) assertMatch(args.digest, /^[a-f0-9]{64}$/);
        return { data: kind ? { kind } : null };
      }
      if (name !== "main_workspace_wa_reply" || !found || found.sent) return { data: null };
      if (args.operation === "stage") found.content = args.content;
      if (args.operation === "finish") found.sent = true;
      return { data: found.content ? { content: found.content, lease: "1" } : null };
    },
    from(name: string) {
      assertEquals(name, "whatsapp_delivery_logs");
      return { update(values: Record<string, unknown>) {
        statuses.push(values);
        const query = { eq: () => query, in: () => query, select: () => query, maybeSingle: () => ({ data: { id: "1" } }) };
        return query;
      } };
    },
  })) as unknown as NonNullable<Parameters<typeof handleWebhook>[1]>;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.WHATSAPP_APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const meta = async (value: object, valid = true) => {
    const body = JSON.stringify({ entry: [{ id: "test-account", changes: [{ field: "messages", value: { metadata: { phone_number_id: "test-phone-id" }, ...value } }] }] });
    const digest = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(valid ? body : body + " "))), byte => byte.toString(16).padStart(2, "0")).join("");
    return handleWebhook(new Request("https://example.test/functions/v1/workspace-whatsapp-webhook", {
      method: "POST", headers: { "x-hub-signature-256": "sha256=" + digest }, body,
    }), connect);
  };
  const message = (id: number, text: string) => ({ messages: [{ id: `fixture-message-${id}`, type: "text", from: "919876543210", text: { body: text }, timestamp: String(Math.floor(Date.now() / 1000)) }] });
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    globalThis.fetch = (_input, init) => {
      providerAttempts.push(JSON.parse(String(init?.body)));
      const status = busyOnce ? 503 : 200;
      busyOnce = false;
      return Promise.resolve(new Response(null, { status }));
    };
    const verification = await handleWebhook(new Request("https://example.test/?hub.mode=subscribe&hub.verify_token=fixture-verify-token&hub.challenge=123"), connect);
    assertEquals(await verification.text(), "123");
    assertEquals((await meta(message(1, "Hello LINK ABC23456"), false)).status, 401);
    assertEquals(providerAttempts.length, 0);
    assertEquals((await meta(message(1, "Hello LINK ABC23456"))).status, 503);
    assertEquals((await meta(message(1, "Hello LINK ABC23456"))).status, 200);
    assertEquals((await meta(message(1, "Hello LINK ABC23456"))).status, 200);
    assertEquals(registered, 1);
    assertEquals(providerAttempts.length, 2);
    assertEquals(providerAttempts[0], providerAttempts[1]);
    assertMatch(providerAttempts[0].text.body, /masked number verify karke Confirm/);
    for (const [id, code] of [[2, "ABC2"], [3, "ZZZ99999"], [4, "ABC34567"], [5, "ABC23456"]] as const) {
      assertEquals((await meta(message(id, "Hello LINK " + code))).status, 200);
      assertMatch(providerAttempts.at(-1).text.body, /Link adhura ya invalid.*bina edit kiye send/);
    }
    await meta(message(6, "My tasks"));
    await meta(message(7, "My tasks"));
    assertEquals(providerAttempts.length, 7);
    assertEquals(providerAttempts[6].text.body, 'Nova se baat karne ke liye Plivex app mein “Nova on WhatsApp” tap karein.');
    Deno.env.set("NOVA_WHATSAPP_ENABLED", "false");
    await meta({ ...message(8, "My tasks"), statuses: ["sent", "delivered", "read", "failed", "unknown"].map(status => ({ id: "fixture-reminder", status })) });
    assertEquals(registered, 7);
    assertEquals(providerAttempts.length, 7);
    assertEquals(statuses.map(status => status.status), ["sent", "delivered", "read", "failed"]);
  } finally {
    globalThis.fetch = realFetch;
    for (const [name, value] of originalEnv) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});
