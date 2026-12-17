import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const countries = [
  ["IN", "INR", "IN", "GST_18", [1800], 1800],
  ["US", "USD", "CA", "SALES_TAX", [625, 100], 725],
  ["GB", "GBP", "GB", "VAT_STD", [2000], 2000],
  ["AE", "AED", "AE", "VAT_STD", [500], 500],
  ["CA", "CAD", "QC", "GST_QST", [500, 997.5], 1498],
  ["AU", "AUD", "AU", "GST_STD", [1000], 1000],
  ["SG", "SGD", "SG", "GST_STD", [900], 900],
] as const;

Deno.test("the Main Workspace quotation entrypoint prices verified market fixtures and keeps US baseline rows on manual review", async () => {
  let requestHandler: (request: Request) => Promise<Response> | undefined;
  const originalServe = Deno.serve;
  const originalFetch = globalThis.fetch;
  const originalEnv = Deno.env.get;
  let market: typeof countries[number] = countries[0];
  let published = true;
  let memberRole = "admin";
  let savedQuotation: Record<string, unknown> | null = null;
  let quotationInsertCount = 0;
  Deno.serve = ((handler: typeof requestHandler) => {
    requestHandler = handler;
  }) as typeof Deno.serve;
  Deno.env.get = (name) => ({
    SUPABASE_URL: "https://quotation-test.invalid",
    SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
    ALLOW_DRAFT_TAX_RULES: "false",
  } as Record<string, string>)[name];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const [country_code, currency_code, jurisdiction_id, tax_code, rates] = market;
    const responses: Record<string, unknown> = {
      "/auth/v1/user": { id: "fixture-user", email: "test@example.invalid", aud: "authenticated" },
      "/rest/v1/profiles": { workspace_id: "qa-workspace", role: "admin" },
      "/rest/v1/workspace_settings": { workspace_id: "qa-workspace", country_code, currency_code },
      "/rest/v1/workspace_members": { role: memberRole, status: "active" },
      "/rest/v1/business_profile": { country_code },
      "/rest/v1/tax_rule_versions": published &&
        url.searchParams.get("jurisdiction_id") === "eq." + jurisdiction_id ? [{
          country_code, currency_code, jurisdiction_id, tax_code, version: "test-1",
          treatment: "standard", effective_from: "2026-01-01", effective_to: null,
          reviewed_on: "2026-01-01", reviewed_by: "Fixture reviewer", source_url: "https://example.invalid/tax",
          status: "verified", components: rates.map((rateBps, index) => ({ id: String(index), name: "Tax", rateBps, baselineOnly: country_code === "US" })),
        }] : [],
    };
    if (url.pathname === "/rest/v1/quotations") {
      const request = input instanceof Request ? input : null;
      const method = String(init?.method || request?.method || "GET").toUpperCase();
      if (method === "POST") {
        const rawBody = init?.body ?? (request ? await request.clone().text() : "{}");
        const values = JSON.parse(String(rawBody));
        quotationInsertCount += 1;
        savedQuotation = { id: "fixture-quotation-id", ...values };
        return Promise.resolve(Response.json(savedQuotation, { status: 201 }));
      }
      return Promise.resolve(Response.json(savedQuotation ? [savedQuotation] : []));
    }
    if (url.pathname.endsWith("/functions/v1/tax-api-integration")) {
      if (country_code === "US") return Promise.resolve(Response.json({
        ok: true, provider: "taxautomator", cache_status: "MISS_REFRESHED", degraded: false,
        data: { source_updated_at: "2026-12-01T00:00:00Z", data: {
          total_rate: 0.0725, effective_period: "[2026-01-01,2027-01-01)",
        } },
      }));
      if (country_code === "CA") return Promise.resolve(Response.json({
        ok: true, provider: "canada_sales_tax", cache_status: "MISS_REFRESHED", degraded: false,
        data: { source_updated_at: "2026-12-01T00:00:00Z", data: [{
          province: "qc", start: "2026-01-01", gst: 0.05, pst: 0.09975, applicable: 0.14975,
          source: "Canada Sales Tax API fixture", updated_at: "2026-12-01T00:00:00Z",
        }] },
      }));
      const standardRate = country_code === "GB" ? 20 : 10;
      return Promise.resolve(Response.json({
        ok: true, provider: "avatcado", cache_status: "MISS_REFRESHED", degraded: false,
        data: { source_updated_at: "2026-12-01T00:00:00Z", data: {
          standard_rate: standardRate, effective_from: "2026-01-01", effective_to: "2027-01-01",
        } },
      }));
    }
    if (!(url.pathname in responses)) throw new Error("Unexpected test request " + url.pathname);
    return Promise.resolve(Response.json(responses[url.pathname]));
  };
  try {
    await import("./index.ts");
    const invoke = async (overrides: Record<string, unknown> = {}, auth = true) => {
      const response = await requestHandler(new Request("https://quotation-test.invalid", {
        method: "POST",
        headers: auth ? { Authorization: "Bearer fixture-token" } : {},
        body: JSON.stringify({
          action: "calculate", workspace_id: "qa-workspace", currency_code: market[1],
          tax_jurisdiction_id: market[2], india_supply_type: "INTRA", tax_code: market[3],
          tax_treatment:"standard", tax_category_id:"standard-rated", tax_treatment_confirmed:true,
          issue_date: "2026-12-01", collection_obligation_attested:true,
          items: [{ description: "Fixture", quantity: 0.07, unit_price_minor: 150000 }],
          discount_minor: 500, shipping_minor: 400, shipping_taxable: false, shipping_taxability_confirmed: true, ...overrides,
        }),
      }));
      if (!response) throw new Error("Quotation handler was not registered.");
      return { status: response.status, body: await response.json() };
    };

    for (const entry of countries) {
      market = entry;
      if (entry[0] === "US") {
        const missingPostal = await invoke({
          tax_city:"Los Angeles", tax_county:"Los Angeles",
          collection_obligation_attested:true, nexus_confirmed:true, product_taxability_confirmed:true,
        });
        assertEquals(missingPostal.status, 422);
        assertEquals(missingPostal.body.code, "US_TAX_CONFIRMATIONS_REQUIRED");
        const usEstimate = await invoke({
          tax_city:"Los Angeles", tax_county:"Los Angeles", tax_postal_code:"90012",
          collection_obligation_attested:true, nexus_confirmed:true, product_taxability_confirmed:true,
        });
        assertEquals(usEstimate.status, 200, JSON.stringify(usEstimate.body));
        assertEquals(usEstimate.body.status, "baseline_estimate");
        assertEquals(usEstimate.body.tax_minor, 725);
        assertEquals(usEstimate.body.tax_snapshot.apiRateSource, "taxautomator");
        assertEquals(usEstimate.body.tax_snapshot.destinationJurisdiction.city, "Los Angeles");
        assertEquals(usEstimate.body.tax_snapshot.destinationJurisdiction.county, "Los Angeles");
        assertEquals(usEstimate.body.tax_snapshot.destinationJurisdiction.postalCode, "90012");
        continue;
      }
      const { status, body } = await invoke();
      assertEquals(status, 200, JSON.stringify(body));
      assertEquals(body.status, entry[0] === "CA" ? "baseline_estimate" : "verified");
      assertEquals(body.tax_minor, entry[5], entry[0]);
      assertEquals(body.total_minor, 10400 + entry[5]);
      assertEquals(body.tax_snapshot.version, ["IN", "AE", "SG"].includes(entry[0]) ? "test-1" : "provider-api");
      assertEquals(body.tax_snapshot.jurisdictionId, entry[2]);
      assertEquals(body.components.every((component: { baselineOnly: boolean }) => component.baselineOnly === (entry[0] === "CA")), true);
      if (["CA", "US"].includes(entry[0])) {
        const prefixed = await invoke({ tax_jurisdiction_id: entry[0] + "-" + entry[2] });
        assertEquals(prefixed.body.tax_minor, entry[5]);
        assertEquals((await invoke({ tax_jurisdiction_id: "GB-ON" })).status, 422);
      }
      if (entry[0] === "IN") {
        assertEquals(body.components.map((entry: { id: string }) => entry.id), ["CGST", "SGST"]);
        const interstate = await invoke({ india_supply_type: "INTER" });
        assertEquals(interstate.body.components[0].id, "IGST");
      }
    }
    market = countries.find((entry) => entry[0] === "GB")!;
    const taxableShipping = await invoke({ shipping_taxable: true });
    assertEquals(taxableShipping.status, 200);
    assertEquals(taxableShipping.body.taxable_minor, 10400);
    assertEquals(taxableShipping.body.tax_minor, 2080);
    assertEquals(taxableShipping.body.total_minor, 12480);
    assertEquals(taxableShipping.body.tax_snapshot.shippingTaxable, true);
    const missingShippingConfirmation = await invoke({ shipping_taxability_confirmed: false });
    assertEquals(missingShippingConfirmation.status, 422);
    assertEquals(missingShippingConfirmation.body.code, "SHIPPING_TAXABILITY_CONFIRMATION_REQUIRED");

    const reverseChargeQuote = await invoke({
      tax_treatment:"reverse-charge", tax_category_id:"GB_REVERSE_CHARGE_CONSTRUCTION_STANDARD",
    });
    assertEquals(reverseChargeQuote.status, 422);
    assertEquals(reverseChargeQuote.body.code, "REVERSE_CHARGE_QUOTATION_REVIEW_REQUIRED");

    const missingTreatmentConfirmation = await invoke({ tax_treatment_confirmed: false });
    assertEquals(missingTreatmentConfirmation.status, 422);
    assertEquals(missingTreatmentConfirmation.body.code, "TAX_TREATMENT_CONFIRMATION_REQUIRED");
    const missingCategory = await invoke({ tax_category_id: "unknown-category" });
    assertEquals(missingCategory.status, 422);
    assertEquals(missingCategory.body.code, "TAX_CATEGORY_CONFIRMATION_REQUIRED");
    assertEquals((await invoke({ currency_code: "USD" })).status, 422);
    assertEquals((await invoke({ issue_date: "2026-02-30" })).status, 400);
    assertEquals((await invoke({}, false)).status, 401);
    assertEquals((await invoke({ workspace_id: "other-workspace" })).status, 403);
    market = countries.find((entry) => entry[0] === "AE")!;
    const aeExempt = await invoke({
      tax_treatment:"exempt", tax_category_id:"AE_EXEMPT_FINANCIAL_SERVICES",
    });
    assertEquals(aeExempt.status, 200);
    assertEquals(aeExempt.body.tax_snapshot.treatment, "exempt");
    assertEquals(aeExempt.body.tax_minor, 0);
    assertEquals(aeExempt.body.total_minor, 10400);

    market = countries.find((entry) => entry[0] === "AU")!;
    const auGstFree = await invoke({
      tax_treatment:"gst-free", tax_category_id:"AU_GST_FREE_BASIC_FOOD",
    });
    assertEquals(auGstFree.status, 200);
    assertEquals(auGstFree.body.tax_snapshot.treatment, "gst-free");
    assertEquals(auGstFree.body.tax_minor, 0);

    market = countries.find((entry) => entry[0] === "SG")!;
    const sgOutOfScope = await invoke({
      tax_treatment:"out-of-scope", tax_category_id:"SG_OUT_OF_SCOPE_OVERSEAS_TO_OVERSEAS_GOODS",
    });
    assertEquals(sgOutOfScope.status, 200);
    assertEquals(sgOutOfScope.body.tax_snapshot.treatment, "out-of-scope");
    assertEquals(sgOutOfScope.body.tax_minor, 0);

    market = countries.find((entry) => entry[0] === "AE")!;
    published = false;
    const missing = await invoke();
    assertEquals(missing.status, 422);
    assertEquals(missing.body.code, "NO_EFFECTIVE_TAX_RULE");

    published = true;
    market = countries.find((entry) => entry[0] === "GB")!;
    const confirmation = {
      action: "confirm",
      quotation_number: "QTN-ABC12345",
      client_name: "Fixture Client",
      client_email: "BILLING@EXAMPLE.TEST",
      document_items: [{ id: "line-1", description: "Fixture", quantity: 0.07, rate: 1500 }],
      tax_context: { countryCode: "GB", taxTreatment: "standard" },
      terms: "Net 15",
      notes: "Confirmed fixture",
      bank: "",
      signature: "",
      design: "classic",
      confirmation_key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    };
    const confirmed = await invoke(confirmation);
    assertEquals(confirmed.status, 200, JSON.stringify(confirmed.body));
    assertEquals(confirmed.body.ok, true);
    assertEquals(confirmed.body.duplicate, false);
    assertEquals(confirmed.body.quotation.total, 124);
    assertEquals(confirmed.body.quotation.tax_estimate.taxMinor, 2000);
    assertEquals(confirmed.body.quotation.tax_estimate.totalMinor, 12400);
    assertEquals(confirmed.body.quotation.status, "sent");
    assertEquals(quotationInsertCount, 1);

    const retry = await invoke(confirmation);
    assertEquals(retry.status, 200);
    assertEquals(retry.body.duplicate, true);
    assertEquals(quotationInsertCount, 1);

    const changedConfirmation = await invoke({ ...confirmation, terms: "Net 30" });
    assertEquals(changedConfirmation.status, 409);
    assertEquals(quotationInsertCount, 1);

    const mismatchedDocument = await invoke({
      ...confirmation,
      confirmation_key: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      document_items: [{ id: "line-1", description: "Fixture", quantity: 0.07, rate: 1499 }],
    });
    assertEquals(mismatchedDocument.status, 422);
    assertEquals(quotationInsertCount, 1);

    memberRole = "accountant";
    const deniedRole = await invoke({
      ...confirmation,
      confirmation_key: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    });
    assertEquals(deniedRole.status, 403);
    assertEquals(deniedRole.body.error, "QUOTATION_PERMISSION_REQUIRED");
    assertEquals(quotationInsertCount, 1);
    memberRole = "admin";
  } finally {
    Deno.serve = originalServe;
    Deno.env.get = originalEnv;
    globalThis.fetch = originalFetch;
  }
});
