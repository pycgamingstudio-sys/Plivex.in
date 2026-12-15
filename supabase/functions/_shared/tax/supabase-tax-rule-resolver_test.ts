import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveSupabaseTaxRule } from "./supabase-tax-rule-resolver.ts";

type Row = {
  country_code: string;
  jurisdiction_id: string;
  currency_code: string;
  tax_code: string;
  version: string;
  treatment: string;
  effective_from: string;
  effective_to: string | null;
  status: string;
  components: { id: string; rateBps: number; baselineOnly?: boolean; source?: string }[];
};
function row(overrides: Partial<Row> = {}): Row {
  return {
    country_code: "GB", jurisdiction_id: "GB", currency_code: "GBP", tax_code: "VAT_STANDARD",
    version: "published-v1", treatment: "standard", effective_from: "2025-01-01",
    effective_to: null, status: "verified", components: [{ id: "VAT", rateBps: 2000, baselineOnly: true }],
    ...overrides,
  };
}

function fixtureDatabase(rows: Row[]) {
  let selected = [...rows];
  const query = {
    select() { return query; },
    eq(field: keyof Row, value: string) { selected = selected.filter(item => item[field] === value); return query; },
    in(field: keyof Row, values: string[]) { selected = selected.filter(item => values.includes(String(item[field]))); return query; },
    lte(field: keyof Row, value: string) { selected = selected.filter(item => String(item[field]) <= value); return query; },
    or(filter: string) {
      const date = filter.split("effective_to.gte.")[1];
      selected = selected.filter(item => item.effective_to === null || item.effective_to >= date);
      return query;
    },
    order() { return { data: selected, error: null }; },
  };
  return { schema: (schema: string) => {
    assertEquals(schema, "global");
    return { from: (table: string) => { assertEquals(table, "tax_rule_versions"); return query; } };
  } };
}

Deno.test("rule lookup selects the configured country, date window and default standard treatment", async () => {
  const records = [
    row({ version: "new", effective_from: "2026-04-01" }),
    row({ version: "old", effective_to: "2026-03-31" }),
    row({ treatment: "zero-rated", tax_code: "VAT_ZERO", components: [{ id: "VAT", rateBps: 0 }] }),
    row({ jurisdiction_id: "OTHER" }),
    row({ country_code: "AE", currency_code: "AED" }),
  ];
  for (const [invoiceDate, version] of [["2026-03-31", "old"], ["2026-04-01", "new"]]) {
    const result = await resolveSupabaseTaxRule(fixtureDatabase(records), { countryCode: "GB", invoiceDate }, false);
    assert(result.ok);
    assertEquals(result.mode, "verified");
    assertEquals(result.rule.version, version);
    assertEquals(result.rule.components.map(component => component.rateBps), [2000]);
    assertEquals(result.rule.components.map(component => component.baselineOnly), [true]);
  }
  const outsideWindow = await resolveSupabaseTaxRule(fixtureDatabase(records), { countryCode: "GB", invoiceDate: "2024-12-31" }, false);
  assert(!outsideWindow.ok);
  assertEquals(outsideWindow.code, "NO_EFFECTIVE_TAX_RULE");
});

Deno.test("US state baseline rows always require manual review", async () => {
  const us = row({ country_code: "US", jurisdiction_id: "CA", currency_code: "USD", tax_code: "ST_CA" });
  const result = await resolveSupabaseTaxRule(fixtureDatabase([us]), {
    countryCode: "US", jurisdictionId: "CA", invoiceDate: "2026-12-01",
  }, false);
  assert(!result.ok);
  assertEquals(result.code, "US_TAX_MANUAL_REVIEW_REQUIRED");
});

Deno.test("Nova Scotia HST historical dates fail closed before the 2025-04-01 decrease", async () => {
  const ns = row({ country_code: "CA", jurisdiction_id: "NS", currency_code: "CAD", tax_code: "HST_NS" });
  const result = await resolveSupabaseTaxRule(fixtureDatabase([ns]), {
    countryCode: "CA", jurisdictionId: "NS", invoiceDate: "2025-03-31",
  }, false);
  assert(!result.ok);
  assertEquals(result.code, "HISTORICAL_RATE_REVIEW_REQUIRED");
});

Deno.test("Canadian PST and QST components resolve to provincial primary sources", async () => {
  const cases = [
    ["BC", "PST_BC", "https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/12035_03"],
    ["MB", "RST_MB", "https://www.gov.mb.ca/finance/taxation/taxes/retail.html"],
    ["SK", "PST_SK", "https://sets.saskatchewan.ca/rptp/portal/footer/taxinformation/provincial-sales-tax/!ut/p/z0/04_Sj9CPykssy0xPLMnMz0vMAfIjo8ziTRw93A2cgg38LSxDDA0Cg928w8LMnI0N_Iz1C7IdFQFO_Ess/"],
    ["QC", "QST_QC", "https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/basic-rules-for-applying-the-gsthst-and-qst/tables-of-gst-and-qst-rates/"],
  ] as const;
  for (const [province, taxCode, expectedSource] of cases) {
    const provinceRow = row({
      country_code: "CA", jurisdiction_id: province, currency_code: "CAD", tax_code: taxCode,
      components: [{ id: taxCode, rateBps: 700, baselineOnly: true, source: "https://www.canada.ca/" }],
    });
    const result = await resolveSupabaseTaxRule(fixtureDatabase([provinceRow]), {
      countryCode: "CA", jurisdictionId: province, invoiceDate: "2026-12-01",
    }, false);
    assert(result.ok);
    assertEquals(result.rule.components[0].source, expectedSource);
    assertEquals(result.rule.components[0].baselineOnly, true);
  }
});

Deno.test("non-standard tax treatments require an exact supported country and category mapping", async () => {
  const cases = [
    ["GB", "GB", "reduced", "GB_REDUCED_DOMESTIC_FUEL_POWER", "VAT_RED", 500],
    ["GB", "GB", "zero-rated", "GB_ZERO_RATED_BOOKS_PRINTED_MATTER", "VAT_ZERO", 0],
    ["AE", "AE", "zero-rated", "AE_ZERO_RATED_EXPORTS", "VAT_ZERO", 0],
    ["AU", "AU", "gst-free", "AU_GST_FREE_BASIC_FOOD", "AU-GST-FREE", 0],
    ["SG", "SG", "zero-rated", "SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES", "GST_ZERO", 0],
  ] as const;
  for (const [countryCode, jurisdictionId, treatment, taxCategoryId, taxCode, rateBps] of cases) {
    const sourceRow = row({
      country_code: countryCode, jurisdiction_id: jurisdictionId,
      currency_code: ({ GB: "GBP", AE: "AED", AU: "AUD", SG: "SGD" } as Record<string, string>)[countryCode],
      treatment, tax_code: taxCode, components: [{ id: taxCode, rateBps, baselineOnly: true }],
    });
    const result = await resolveSupabaseTaxRule(fixtureDatabase([sourceRow]), {
      countryCode, jurisdictionId, invoiceDate: "2026-12-01", treatment, taxCategoryId,
    }, false);
    assert(result.ok, `${countryCode} ${taxCategoryId}`);
    assertEquals(result.rule.treatment, treatment);
    assertEquals(result.rule.taxCategoryId, taxCategoryId);
    assertEquals(result.rule.components[0].rateBps, rateBps);
  }
  const unsupported = await resolveSupabaseTaxRule(fixtureDatabase([]), {
    countryCode: "AE", jurisdictionId: "AE", invoiceDate: "2026-12-01",
    treatment: "exempt", taxCategoryId: "AE_EXEMPT_FINANCIAL_SERVICES",
  }, false);
  assert(!unsupported.ok);
  assertEquals(unsupported.code, "UNSUPPORTED_TAX_CATEGORY");
});

Deno.test("source-backed special categories resolve from the versioned country rule registry", async () => {
  const cases = [
    ["GB", "exempt", "GB_EXEMPT_ELIGIBLE_BODY_EDUCATION"],
    ["AE", "exempt", "AE_EXEMPT_FINANCIAL_SERVICES"],
    ["AE", "zero-rated", "AE_ZERO_RATED_QUALIFYING_HEALTHCARE"],
    ["AE", "zero-rated", "AE_ZERO_RATED_QUALIFYING_EDUCATION"],
    ["AU", "exempt", "AU_INPUT_TAXED_FINANCIAL_SERVICES"],
    ["SG", "exempt", "SG_EXEMPT_FINANCIAL_SERVICES"],
    ["SG", "exempt", "SG_EXEMPT_RESIDENTIAL_PROPERTY"],
    ["SG", "exempt", "SG_EXEMPT_INVESTMENT_PRECIOUS_METALS"],
    ["SG", "out-of-scope", "SG_OUT_OF_SCOPE_OVERSEAS_TO_OVERSEAS_GOODS"],
    ["GB", "reverse-charge", "GB_REVERSE_CHARGE_CONSTRUCTION_STANDARD"],
    ["AE", "reverse-charge", "AE_REVERSE_CHARGE_PRECIOUS_METALS_STONES"],
  ] as const;
  const currencies: Record<string,string> = { GB:"GBP", AE:"AED", AU:"AUD", SG:"SGD" };
  for (const [countryCode, treatment, taxCategoryId] of cases) {
    const result = await resolveSupabaseTaxRule(fixtureDatabase([]), {
      countryCode, jurisdictionId:countryCode, invoiceDate:"2026-12-01", treatment, taxCategoryId,
    }, false);
    assert(result.ok, `${countryCode} ${taxCategoryId}`);
    assertEquals(result.mode, "verified");
    assertEquals(result.rule.treatment, treatment);
    assertEquals(result.rule.taxCategoryId, taxCategoryId);
    assertEquals(result.rule.currencyCode, currencies[countryCode]);
    assertEquals(result.rule.components.every(component => component.baselineOnly === false), true);
  }
});

Deno.test("Canadian special treatments remain blocked until province-specific components are verified", async () => {
  const result = await resolveSupabaseTaxRule(fixtureDatabase([]), {
    countryCode:"CA", jurisdictionId:"ON", invoiceDate:"2026-12-01",
    treatment:"zero-rated", taxCategoryId:"CA_ZERO_RATED_EXPORTS",
  }, false);
  assert(!result.ok);
  assertEquals(result.code, "UNSUPPORTED_TAX_CATEGORY");
});

Deno.test("destination rules do not fall back to another province or draft status", async () => {
  const records = [
    row({ country_code: "CA", jurisdiction_id: "ON", currency_code: "CAD", tax_code: "HST_ON", status: "draft" }),
    row({ country_code: "CA", jurisdiction_id: "QC", currency_code: "CAD", tax_code: "GST_QC" }),
  ];
  const input = { countryCode: "CA", jurisdictionId: "ON", invoiceDate: "2026-04-01", treatment: "standard" };
  const production = await resolveSupabaseTaxRule(fixtureDatabase(records), input, false);
  assert(!production.ok);
  assertEquals(production.code, "NO_EFFECTIVE_TAX_RULE");
  const testMode = await resolveSupabaseTaxRule(fixtureDatabase(records), input, true);
  assert(testMode.ok);
  assertEquals(testMode.mode, "draft_test");
  assertEquals(testMode.rule.jurisdictionId, "ON");
});
