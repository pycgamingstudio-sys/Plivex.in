import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runWhatsAppNovaTurn } from "./nova-turn.ts";

const actor = {
  verified: true, userId: "33333333-3333-4333-8333-333333333333",
  workspaceId: "main-workspace", role: "owner", permissions: [],
  entitlements: ["nova.whatsapp"], channel: "whatsapp" as const,
};
const linkId = "11111111-1111-4111-8111-111111111111";
const eventId = "22222222-2222-4222-8222-222222222222";

Deno.test("WhatsApp turn uses the shared runtime and only bounded task context", async () => {
  const calls: string[] = [];
  const admin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push(name);
      if (name === "main_workspace_nova_reserve") return { data: true };
      if (name === "main_workspace_wa_context") {
        assertEquals(args, { link_key: linkId, event_key: eventId });
        return { data: { ok: true, context: { tasks: { available: true, open_count: 1, overdue_count: 0, items: [{ title: "Call customer", status: "todo" }] } } } };
      }
      throw new Error("unexpected rpc");
    },
  };
  const generate = async ({ requestOptions }: any) => {
    const body = JSON.parse(requestOptions.body);
    assertEquals(body.generationConfig.maxOutputTokens, 700);
    assertEquals(body.contents[0].role, "user");
    return { ok: true, result: { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "You have one open task: Call customer.", actions: [] }) }] } }] } };
  };
  const result = await runWhatsAppNovaTurn(admin, actor, linkId, eventId, "What are my tasks?", generate as any);
  assertEquals(result.ok, true);
  assertEquals(result.channel, "whatsapp");
  assertEquals(result.reply, "You have one open task: Call customer.");
  assertEquals(result.pendingActions, []);
  assertEquals(calls, ["main_workspace_nova_reserve", "main_workspace_wa_context"]);
});

Deno.test("WhatsApp turn fails closed when workspace budget reservation is denied", async () => {
  const calls: string[] = [];
  const admin = { rpc: async (name: string) => { calls.push(name); return { data: false }; } };
  const result = await runWhatsAppNovaTurn(admin, actor, linkId, eventId, "Show my tasks", (async () => { throw new Error("must not generate"); }) as any);
  assertEquals(result.ok, false);
  assertEquals(result.error, "QUOTA_EXCEEDED");
  assertEquals(calls, ["main_workspace_nova_reserve"]);
});

Deno.test("WhatsApp turn rejects model-proposed writes in every supported output shape", async () => {
  const admin = { rpc: async (name: string) => name === "main_workspace_nova_reserve"
    ? { data: true } : { data: { ok: true, context: { tasks: { available: true, items: [] } } } } };
  const outputs = [
    { reply: "Saved.", actions: [{ type: "create_invoice", payload: {} }] },
    { reply: "Saved.", action: { type: "create_invoice", payload: {} } },
    { reply: "Saved.", actions: { type: "create_invoice", payload: {} } },
  ];
  for (const output of outputs) {
    const generate = async () => ({ ok: true, result: { candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] } });
    const result = await runWhatsAppNovaTurn(admin, actor, linkId, eventId, "Create an invoice", generate as any);
    assertEquals(result.ok, false);
    assertEquals(result.error, "ACTION_VALIDATION_FAILED");
  }
});

Deno.test("WhatsApp turn fails closed when the context RPC is unavailable", async () => {
  const admin = { rpc: async (name: string) => name === "main_workspace_nova_reserve"
    ? { data: true } : { data: null, error: { message: "offline" } } };
  const result = await runWhatsAppNovaTurn(admin, actor, linkId, eventId, "Show tasks", (async () => { throw new Error("must not generate"); }) as any);
  assertEquals(result.ok, false);
  assertEquals(result.error, "NOVA_TURN_FAILED");
});
