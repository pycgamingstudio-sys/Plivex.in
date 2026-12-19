import { assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";

Deno.test("invoice and quotation tokens validate expiry, revocation, workspace, and the production host", async () => {
  const serve = Deno.serve;
  const keys = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
  const saved = keys.map(name => Deno.env.get(name));
  try {
    // Import the production HTTP handler without binding a local server or reaching any service.
    Deno.serve = (() => null) as unknown as typeof Deno.serve;
    const { handleInvoiceShare } = await import("./index.ts");
    keys.forEach(name => Deno.env.set(name, "fixture"));
    const workspace = "fixture-main";
    const quote = { number: "Q-01", date: "2026-12-01", currency: "INR", total: 50,
      items: [{ description: "Sample", quantity: 1, rate: 50 }], bankAccount: "private", password: "private" };
    const rows: any[] = [];
    let views = 0;
    let canCreate = true;
    let role = "admin";
    const createClient = (() => ({
      auth: { getUser: () => ({ data: { user: { id: "fixture-user" } } }) },
      rpc(name: string) {
        if (name === "record_invoice_share_view") views++;
        return { data: name === "main_workspace_user_has_permission" ? canCreate : true };
      },
      from(table: string) {
        const where = new Map();
        const query = {
          select: () => query,
          eq: (column: string, value: unknown) => { where.set(column, value); return query; },
          insert: (values: any) => {
            assertEquals(values.workspace_id, workspace);
            assertEquals(values.created_by, "fixture-user");
            rows.push({ ...values, id: `link-${rows.length}`, expires_at: "2099-01-01T00:00:00Z" });
            return { error: null };
          },
          maybeSingle: () => ({ data: table === "invoice_share_links" ? rows.find(row => row.token_hash === where.get("token_hash"))
            : table === "invoices" ? { id: "badd0000-0000-4000-8000-000000000000", workspace_id: workspace, number: "INV-01", total: 50, currency: "INR" }
            : table === "workspace_settings" ? { currency_code: "INR" } : { workspace_id: workspace, role } }),
        };
        return query;
      },
    })) as unknown as NonNullable<Parameters<typeof handleInvoiceShare>[1]>;
    const request = (body: object) => handleInvoiceShare(new Request("https://edge.invalid", {
      method: "POST", headers: { Authorization: "Bearer fixture" }, body: JSON.stringify(body),
    }), createClient);
    for (const action of ["create", "create_quotation"]) {
      const create = await request({ action, quotation: quote, invoiceId: "badd0000-0000-4000-8000-000000000000" });
      assertEquals(create.status, 200);
      const issued = await create.json();
      assertMatch(issued.url, /^https:\/\/plivex\.in\/i\/[a-f0-9]{64}$/);
      const token = issued.url.split("/").at(-1);
      const row = rows.at(-1);
      assertEquals(token === row.token_hash, false);
      assertEquals((await request({ action: "public_view", token: "a".repeat(64) })).status, 404);
      const valid = await request({ action: "public_view", token });
      assertEquals(valid.status, 200);
      const result = await valid.json();
      if (action === "create_quotation") {
        assertEquals(result.quotation.number, "Q-01");
        assertEquals(result.quotation.bankAccount, undefined);
        assertEquals(result.quotation.password, undefined);
      } else assertEquals(result.invoice.number, "INV-01");
      assertEquals((await request({ action: "track", event: "download", token })).status, 200);
      row.revoked_at = "2026-12-02T00:00:00Z";
      assertEquals((await request({ action: "track", token })).status, 404);
      row.revoked_at = null;
      row.expires_at = "2026-01-01T00:00:00Z";
      assertEquals((await request({ action: "public_view", token })).status, 404);
    }
    role = "employee";
    assertEquals((await request({ action: "create", invoiceId: "badd0000-0000-4000-8000-000000000000" })).status, 403);
    role = "admin";
    canCreate = false;
    assertEquals((await request({ action: "create_quotation", quotation: quote })).status, 403);
    assertEquals(views, 2);
  } finally {
    Deno.serve = serve;
    keys.forEach((name, index) => saved[index] === undefined ? Deno.env.delete(name) : Deno.env.set(name, saved[index]!));
  }
});
