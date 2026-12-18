import { isDraftTaxRulesAllowed } from "./draft-tax-policy.mjs";
import { getSharedTaxTreatmentRuleSet } from "../../../../shared/tax/treatment-rule-registry.mjs";
/**
 * Server-only resolver for global.tax_rule_versions.
 * Draft rows are usable only when ALLOW_DRAFT_TAX_RULES=true; results are
 * explicitly labelled draft_test and must never be treated as production-published.
 */
const validDate = (value: unknown): value is string => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(value + "T00:00:00.000Z"); return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value; };
type TaxRuleComponent = { id:string; name:string; rateBps:number; source:string | null; baselineOnly:boolean };
type ResolvedTaxRule = {
  id:string; version:string; countryCode:string; currencyCode:string; jurisdictionId:string;
  treatment:string; effectiveFrom:string; effectiveTo:string | null; source:string | null;
  reviewedOn:string | null; reviewedBy:string | null; status:string; taxCategoryId:string | null; components:TaxRuleComponent[];
  sourceAuthority?:string | null; scope?:string | null; coverage?:string | null; verified?:boolean;
};
type TaxRuleResolution =
  | { ok:true; mode:"verified" | "draft_test"; rule:ResolvedTaxRule }
  | { ok:false; code:string; message:string };

const COUNTRY_CURRENCY: Record<string,string> = { IN:"INR", US:"USD", GB:"GBP", AE:"AED", CA:"CAD", AU:"AUD", SG:"SGD" };

// Provincial primary sources for additive Canadian components. Federal GST/HST
// components continue to cite the CRA rate and place-of-supply guidance.
const CANADA_COMPONENT_SOURCES: Record<string,string> = {
  "BC:PST_BC": "https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/12035_03",
  "MB:RST_MB": "https://www.gov.mb.ca/finance/taxation/taxes/retail.html",
  "SK:PST_SK": "https://sets.saskatchewan.ca/rptp/portal/footer/taxinformation/provincial-sales-tax/!ut/p/z0/04_Sj9CPykssy0xPLMnMz0vMAfIjo8ziTRw93A2cgg38LSxDDA0Cg928w8LMnI0N_Iz1C7IdFQFO_Ess/",
  "QC:QST_QC": "https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/basic-rules-for-applying-the-gsthst-and-qst/tables-of-gst-and-qst-rates/",
};
const TAX_CATEGORY_RULE_CODES: Record<string,Record<string,Record<string,string>>> = {
  GB: {
    reduced: { GB_REDUCED_DOMESTIC_FUEL_POWER: "VAT_RED" },
    "zero-rated": {
      GB_ZERO_RATED_BOOKS_PRINTED_MATTER: "VAT_ZERO",
      GB_ZERO_RATED_CHILDRENS_CLOTHING: "VAT_ZERO",
    },
  },
  AE: { "zero-rated": { AE_ZERO_RATED_EXPORTS: "VAT_ZERO" } },
  AU: { "zero-rated": { AU_GST_FREE_BASIC_FOOD: "GST_FREE" } },
  SG: { "zero-rated": { SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES: "GST_ZERO" } },
};

export async function resolveSupabaseTaxRule(
  db: any,
  input: { countryCode: string; jurisdictionId?: string | null; invoiceDate: string; treatment?: string; taxCode?: string | null; taxCategoryId?: string | null },
  allowDraft = isDraftTaxRulesAllowed(Deno.env.get("ALLOW_DRAFT_TAX_RULES")),
): Promise<TaxRuleResolution> {
  const countryCode = String(input.countryCode || "").toUpperCase();
  const invoiceDate = input.invoiceDate;
  if (!COUNTRY_CURRENCY[countryCode] || !validDate(invoiceDate)) {
    return { ok:false, code:"INVALID_TAX_RULE_LOOKUP", message:"Workspace country and invoice date are required." };
  }
  const jurisdictionId = String(input.jurisdictionId || (countryCode === "US" || countryCode === "CA" ? "" : countryCode)).trim().toUpperCase();
  if ((countryCode === "US" || countryCode === "CA") && !jurisdictionId) {
    return { ok:false, code:"DESTINATION_JURISDICTION_REQUIRED", message:"Select the destination state or province first." };
  }
  // US state rows remain available as explicitly unverified fallback estimates.
  // The invoice engine requires destination city/county, seller registration
  // jurisdiction and collection-obligation attestations before using them.
  // They must never be promoted to an automatic verified tax calculation.

  // The published Nova Scotia row contains 14% but incorrectly starts in 2020.
  // CRA confirms the 14% HST began on 2025-04-01. Do not apply that rate to
  // historical invoices until the immutable catalogue has a reviewed prior
  // 15% version with the correct effective window.
  if (countryCode === "CA" && jurisdictionId === "NS" && invoiceDate < "2025-04-01") {
    return { ok:false, code:"HISTORICAL_RATE_REVIEW_REQUIRED", message:"The Nova Scotia HST historical rate window is incomplete in the published catalogue. Review the invoice manually." };
  }

  const treatment = String(input.treatment || "standard");
  const taxCategoryId = String(input.taxCategoryId || "").trim();
  let requestedTaxCode = input.taxCode ? String(input.taxCode).trim() : null;
  if (countryCode !== "IN" && treatment !== "standard") {
    const expectedTaxCode = TAX_CATEGORY_RULE_CODES[countryCode]?.[treatment]?.[taxCategoryId];
    if (!expectedTaxCode) {
      if (["GB", "AE", "AU", "SG"].includes(countryCode) && taxCategoryId) {
        const registryTreatment = countryCode === "AU" && taxCategoryId === "AU_GST_FREE_BASIC_FOOD" ? "gst-free" : treatment;
        const staticRule = getSharedTaxTreatmentRuleSet(countryCode, {
          treatment:registryTreatment, taxCategoryId, asOfDate:invoiceDate, jurisdictionId:jurisdictionId || countryCode,
        });
        if (staticRule.ok && staticRule.rule.verified === true && staticRule.rule.source) {
          return {
            ok:true, mode:"verified",
            rule:{
              id:staticRule.rule.id,version:staticRule.rule.version,
              countryCode,currencyCode:COUNTRY_CURRENCY[countryCode],jurisdictionId,
              treatment:staticRule.rule.treatment,taxCategoryId:staticRule.rule.taxCategoryId,
              effectiveFrom:staticRule.rule.effectiveFrom,effectiveTo:staticRule.rule.effectiveTo ?? null,
              source:staticRule.rule.source,sourceAuthority:staticRule.rule.sourceAuthority,
              scope:staticRule.rule.scope,coverage:staticRule.rule.coverage,
              reviewedOn:staticRule.rule.reviewedOn,reviewedBy:staticRule.rule.reviewedBy,
              status:"verified",verified:true,
              components:staticRule.rule.components.map((component: any) => ({
                id:String(component.id),name:String(component.name || component.id),
                rateBps:Number(component.rateBps),source:String(component.source || staticRule.rule.source),
                baselineOnly:false,
              })),
            },
          };
        }
      }
      return { ok:false, code:"UNSUPPORTED_TAX_CATEGORY", message:"The selected tax treatment/category is not present in the published Workspace tax catalogue." };
    }
    if (requestedTaxCode && requestedTaxCode !== expectedTaxCode) {
      return { ok:false, code:"TAX_CATEGORY_RULE_MISMATCH", message:"The selected tax category does not match its tax rule." };
    }
    requestedTaxCode = expectedTaxCode;
  } else if (countryCode !== "IN" && taxCategoryId && taxCategoryId !== "standard-rated") {
    return { ok:false, code:"UNSUPPORTED_TAX_CATEGORY", message:"Choose a supported standard-rated tax category." };
  }
  const statuses = allowDraft ? ["verified","draft"] : ["verified"];
  const { data, error } = await db.schema("global").from("tax_rule_versions")
    .select("country_code,jurisdiction_id,currency_code,tax_code,version,treatment,effective_from,effective_to,reviewed_on,reviewed_by,source_url,components,status")
    .eq("country_code", countryCode)
    .eq("jurisdiction_id", jurisdictionId)
    .eq("treatment", treatment)
    .in("status", statuses)
    .lte("effective_from", invoiceDate)
    .or("effective_to.is.null,effective_to.gte." + invoiceDate)
    .order("effective_from", { ascending:false });
  if (error) return { ok:false, code:"TAX_RULE_LOOKUP_FAILED", message:"Workspace tax rules could not be loaded." };
  let rows = (data || []).filter((row: any) => row.currency_code === COUNTRY_CURRENCY[countryCode]);
  // This is a federal reference row, not an additional component. Province
  // records already contain the applicable GST/HST/PST/QST components.
  if (countryCode === "CA") rows = rows.filter((row: any) => row.tax_code !== "GST_FED_BASE");
  if (requestedTaxCode) rows = rows.filter((row: any) => row.tax_code === requestedTaxCode);
  if (!rows.length) return { ok:false, code:"NO_EFFECTIVE_TAX_RULE", message:allowDraft
    ? "No effective rule exists for this workspace country and jurisdiction."
    : "No production-published tax rule exists for this workspace country and jurisdiction." };
  // Verified records always win. Draft fallback is explicit test-only mode.
  // Canadian province tax is a set of additive components; never combine a
  // partially published GST/HST row with draft PST/QST rows (or vice versa).
  const verifiedRows = rows.filter((row: any) => row.status === "verified");
  const draftRows = rows.filter((row: any) => row.status === "draft");
  let selectedRows: any[];
  if (countryCode === "CA") {
    if (verifiedRows.length === rows.length) selectedRows = verifiedRows;
    else if (allowDraft && draftRows.length === rows.length) selectedRows = draftRows;
    else return { ok:false, code:"INCOMPLETE_TAX_RULE_SET", message:"All required provincial tax components must share the same publication status." };
  } else {
    selectedRows = verifiedRows.length ? verifiedRows : allowDraft ? draftRows : [];
  }
  if (!selectedRows.length) return { ok:false, code:"NO_VERIFIED_TAX_RULE", message:"No production-published tax rule is available." };
  // Keep the newest effective version for each tax code. Canada may have
  // separate effective dates for GST and PST/QST components in one province.
  const latestByCode = new Map<string, any>();
  for (const row of selectedRows) {
    const previous = latestByCode.get(row.tax_code);
    if (!previous || row.effective_from > previous.effective_from) latestByCode.set(row.tax_code, row);
  }
  const effectiveRows = [...latestByCode.values()];
  // Canada provincial GST/PST/QST rows are additive components for the same
  // destination. GST_FED_BASE is deliberately excluded above to avoid doubling.
  if (countryCode !== "CA" && effectiveRows.length !== 1) {
    return { ok:false, code:"AMBIGUOUS_TAX_RULE", message:"Choose the exact tax category/rule before calculating." };
  }
  const first = effectiveRows[0];
  const components = effectiveRows.flatMap((row: any) => Array.isArray(row.components) ? row.components : []);
  if (!components.length || components.some((c: any) => !Number.isFinite(c.rateBps) || c.rateBps < 0 || c.rateBps > 10000)) {
    return { ok:false, code:"INVALID_TAX_COMPONENTS", message:"The selected tax rule has invalid components." };
  }
  if (countryCode === "US" && components.some((component: any) => component.baselineOnly === true)) {
    return { ok:false, code:"US_TAX_MANUAL_REVIEW_REQUIRED", message:"US state baseline rows are estimates only. A verified destination-specific provider rate is required before calculating or issuing tax." };
  }
  const totalRateBps = components.reduce((sum: number, component: any) => sum + Number(component.rateBps), 0);
  if (totalRateBps > 10000) return { ok:false, code:"COMBINED_RATE_OUT_OF_RANGE", message:"Combined jurisdiction tax rate is outside supported limits." };
  return {
    ok:true,
    mode:first.status === "verified" ? "verified" : "draft_test",
    rule:{
      id:effectiveRows.map((row: any)=>row.tax_code).join("+"), version:first.version,
      countryCode:first.country_code, currencyCode:first.currency_code,
      jurisdictionId:first.jurisdiction_id, treatment:first.treatment, taxCategoryId:taxCategoryId || null,
      effectiveFrom:first.effective_from, effectiveTo:first.effective_to,
      source:first.source_url, reviewedOn:first.reviewed_on, reviewedBy:first.reviewed_by,
      status:first.status, components:components.map((c: any)=>({
        id:String(c.id), name:String(c.name || c.id), rateBps:Number(c.rateBps),
        source:CANADA_COMPONENT_SOURCES[`${first.jurisdiction_id}:${String(c.id)}`] || String(c.source || first.source_url || ""),
        baselineOnly:c.baselineOnly === true,
      })),
    },
  };
}
