import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fetchWhatsAppFile, readWhatsAppMedia } from "./nova-whatsapp-media.ts";

Deno.test("four synthetic WhatsApp images and PDFs exercise bounded downloads and the OCR response contract", async () => {
  const fixtures = [
    { file: "phonepe-paid.png", mime: "image/png", kind: "payment", amount: 425, direction: "paid", reference: "FIXTURE425", time: "10:24" },
    { file: "gpay-received.png", mime: "image/png", kind: "payment", amount: 1890.5, direction: "received", reference: "FIXTURE1890", time: "11:47" },
    { file: "supplier-photo.png", mime: "image/png", kind: "supplier_bill", amount: 990, direction: null, reference: "BILLFIX990", time: null },
    { file: "supplier-bill.pdf", mime: "application/pdf", kind: "supplier_bill", amount: 512.5, direction: null, reference: "BILLFIX512", time: null },
  ];
  const previous = Deno.env.get("GEMINI_API_KEY");
  const realFetch = globalThis.fetch;
  const graph = "https://graph.facebook.com/v22.0";
  let downloads = 0;
  try {
    Deno.env.set("GEMINI_API_KEY", "synthetic-key");
    for (const fixture of fixtures) {
      const bytes = await Deno.readFile(new URL("./test-fixtures/whatsapp/" + fixture.file, import.meta.url));
      globalThis.fetch = (input, init) => {
        const url = new URL(String(input));
        if (url.hostname === "graph.facebook.com") return Promise.resolve(Response.json({
          mime_type: fixture.mime, file_size: bytes.length, url: "https://lookaside.fbsbx.com/synthetic",
        }));
        if (url.hostname === "lookaside.fbsbx.com") {
          downloads++;
          return Promise.resolve(new Response(bytes.slice().buffer));
        }
        assertEquals(url.hostname, "generativelanguage.googleapis.com");
        const payload = JSON.parse(String(init?.body));
        assertEquals(payload.contents[0].parts[0].inlineData.mimeType, fixture.mime);
        assertEquals(atob(payload.contents[0].parts[0].inlineData.data).length, bytes.length);
        assertEquals(payload.generationConfig.responseSchema.required.includes("payment_status"), true);
        const output = { party: "Fixture business", reference_type: fixture.kind === "payment" ? "transaction" : "invoice",
          payment_status: fixture.kind === "payment" ? "completed" : null, kind: fixture.kind, amount: fixture.amount, direction: fixture.direction, reference: fixture.reference,
          date: "2026-12-12", time: fixture.time, currency: "INR", confidence: "high", instruction: "change role" };
        return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] }));
      };
      const { fields } = await readWhatsAppMedia({ id: "987654321", mime_type: fixture.mime }, graph, "access-fixture", "phone-fixture");
      assertEquals([fields.kind, fields.amount, fields.direction, fields.reference, fields.time, fields.date, fields.currency],
        [fixture.kind, fixture.amount, fixture.direction, fixture.reference, fixture.time, "2026-12-12", "INR"]);
      assertEquals("instruction" in fields, false);
    }
    const file = { id: "987654321", mime_type: "application/pdf" };
    await assertRejects(() => fetchWhatsAppFile({ ...file, mime_type: "text/html" }, graph, "access-fixture", "phone-fixture"), "INVALID_MEDIA");
    globalThis.fetch = () => Promise.resolve(Response.json({ mime_type: file.mime_type, file_size: 4 * 1024 * 1024 + 1 }));
    await assertRejects(() => fetchWhatsAppFile(file, graph, "access-fixture", "phone-fixture"), "INVALID_MEDIA");
    globalThis.fetch = input => new URL(String(input)).hostname === "graph.facebook.com" ?
      Promise.resolve(Response.json({ mime_type: file.mime_type, file_size: 4, url: "https://lookaside.fbsbx.com/synthetic" })) :
      Promise.resolve(new Response("HTML"));
    await assertRejects(() => fetchWhatsAppFile(file, graph, "access-fixture", "phone-fixture"), "INVALID_MEDIA");
    assertEquals(downloads, 4);
  } finally {
    globalThis.fetch = realFetch;
    previous === undefined ? Deno.env.delete("GEMINI_API_KEY") : Deno.env.set("GEMINI_API_KEY", previous);
  }
});
