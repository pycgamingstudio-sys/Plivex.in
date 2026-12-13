import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { transactionalWhatsApp } from "./whatsapp-transaction.ts";

Deno.test("approved utility reminders and receipts are sent and logged with Nova paused; unapproved sends are blocked", async () => {
  const env = {
    NOVA_WHATSAPP_ENABLED: "false", WHATSAPP_ACCESS_TOKEN: "fixture-token", WHATSAPP_PHONE_NUMBER_ID: "fixture-phone",
    WHATSAPP_BUSINESS_ACCOUNT_ID: "fixture-business",
  };
  const saved = Object.keys(env).map(name => [name, Deno.env.get(name)] as const);
  const realFetch = globalThis.fetch;
  const posts: any[] = [];
  const deliveryLog: any[] = [];
  let pending: any = null;
  let approved = false;
  let claimed = false;
  const reference = "fe000000-0000-4000-8000-000000000004";
  const ctx = { workspaceId: "fixture-workspace", user: { id: "fixture-user" }, admin: {
    rpc(name: string, args: any) {
      assertEquals(name, "main_workspace_wa_transaction");
      if (args.operation === "request") {
        pending = args.details;
        return { data: { ok: true, request_id: reference } };
      }
      assertEquals(args.operation, "claim");
      if (!approved || claimed) return { data: { ok: false } };
      claimed = true;
      return { data: { ok: true } };
    },
    from(table: string) {
      if (table === "workspace_approval_requests") {
        const chain = { select: () => chain, eq: () => chain, is: () => chain,
          maybeSingle: () => ({ data: approved && !claimed ? { approval_snapshot: pending } : null }) };
        return chain;
      }
      assertEquals(table, "whatsapp_delivery_logs");
      return { insert(log: object) {
        deliveryLog.push(log);
        return { select: () => ({ single: () => ({ data: { id: reference, status: "accepted" } }) }) };
      } };
    },
  } };
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    globalThis.fetch = (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/message_templates")) {
        const name = url.searchParams.get("name");
        const format = name === "invoice_payment_reminder" ? [{ type: "BODY", text: "Invoice {{1}} is due." }] : [];
        return Promise.resolve(Response.json({ data: [{ name, language: "en", category: "UTILITY", status: "APPROVED", components: format }] }));
      }
      posts.push(JSON.parse(String(init?.body)));
      return Promise.resolve(Response.json({ messages: [{ id: `provider-${posts.length}` }] }));
    };
    for (const templateName of ["invoice_payment_reminder", "payment_receipt"]) {
      const templateBodyValues = templateName.includes("reminder") ? ["INV-101"] : [];
      approved = false; claimed = false;
      await transactionalWhatsApp(ctx, { action: "whatsapp.request", reference, templateName, recipientPhone: "+919000000001",
        templateBodyValues, consentConfirmed: true, consentStatement: "Customer opted into reminders" });
      await assertRejects(() => transactionalWhatsApp(ctx, { action: "whatsapp.send", reference }), "APPROVED_TRANSACTION_REQUIRED");
      approved = true;
      await transactionalWhatsApp(ctx, { action: "whatsapp.send", reference });
      await assertRejects(() => transactionalWhatsApp(ctx, { action: "whatsapp.send", reference }), "APPROVED_TRANSACTION_REQUIRED");
      assertEquals(posts.at(-1).template.name, templateName);
      assertEquals(posts.at(-1).template.components?.[0].parameters[0].text, templateBodyValues[0]);
      assertEquals(deliveryLog.at(-1).provider_message_id, `provider-${posts.length}`);
    }
    assertEquals(posts.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    for (const [name, value] of saved) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});
