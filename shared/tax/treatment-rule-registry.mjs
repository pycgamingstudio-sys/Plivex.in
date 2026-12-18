const freezeRule = (rule) => Object.freeze({
  ...rule,
  components: Object.freeze((rule.components || []).map((component) => Object.freeze({ ...component }))),
});

export const TREATMENT_RULES = Object.freeze([
  freezeRule({
    id: "CA-GST-ZERO-RATED-BASIC-GROCERIES-2026-11", version: "2026.11",
    countryCode: "CA", currencyCode: "CAD", taxName: "GST/HST",
    treatment: "zero-rated", taxCategoryId: "CA_ZERO_RATED_BASIC_GROCERIES",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1991-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate.html",
    sourceAuthority: "Canada Revenue Agency", scope: "country", coverage: "basic-groceries-zero-rated-across-canada-only",
    components: [{ id: "CA-GST-HST-ZERO", name: "GST/HST", rateBps: 0, source: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate.html" }],
  }),
  freezeRule({
    id: "AE-VAT-ZERO-RATED-EXPORTS-2026-11", version: "2026.11",
    countryCode: "AE", currencyCode: "AED", taxName: "VAT",
    treatment: "zero-rated", taxCategoryId: "AE_ZERO_RATED_EXPORTS",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2018-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://tax.gov.ae/en/faq.aspx?keyword=What+sectors+will+be+zero+rated%3F",
    sourceAuthority: "UAE Federal Tax Authority",
    scope: "country", coverage: "export-of-goods-and-services-outside-gcc-only",
    components: [{ id: "AE-VAT-ZERO", name: "VAT", rateBps: 0, source: "https://tax.gov.ae/en/faq.aspx?keyword=What+sectors+will+be+zero+rated%3F" }],
  }),
  freezeRule({
    id: "AE-VAT-EXEMPT-FINANCIAL-SERVICES-2026-11", version: "2026.11",
    countryCode: "AE", currencyCode: "AED", taxName: "VAT",
    treatment: "exempt", taxCategoryId: "AE_EXEMPT_FINANCIAL_SERVICES",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2018-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://tax.gov.ae/en/faq.aspx?keyword=exempt",
    sourceAuthority: "UAE Federal Tax Authority",
    scope: "country", coverage: "financial-services-exemption-category-only",
    components: [{ id: "AE-VAT-EXEMPT", name: "VAT", rateBps: 0, source: "https://tax.gov.ae/en/faq.aspx?keyword=exempt" }],
  }),
  freezeRule({
    id: "AU-GST-FREE-BASIC-FOOD-2026-11", version: "2026.11",
    countryCode: "AU", currencyCode: "AUD", taxName: "GST",
    treatment: "gst-free", taxCategoryId: "AU_GST_FREE_BASIC_FOOD",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2000-07-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/when-to-charge-gst-and-when-not-to/gst-free-sales",
    sourceAuthority: "Australian Taxation Office",
    scope: "country", coverage: "basic-food-gst-free-category-only",
    components: [{ id: "AU-GST-FREE", name: "GST", rateBps: 0, source: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/when-to-charge-gst-and-when-not-to/gst-free-sales" }],
  }),
  freezeRule({
    id: "AU-GST-INPUT-TAXED-FINANCIAL-SERVICES-2026-11", version: "2026.11",
    countryCode: "AU", currencyCode: "AUD", taxName: "GST",
    treatment: "exempt", taxCategoryId: "AU_INPUT_TAXED_FINANCIAL_SERVICES",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2000-07-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/when-to-charge-gst-and-when-not-to/input-taxed-sales",
    sourceAuthority: "Australian Taxation Office",
    scope: "country", coverage: "input-taxed-financial-services-category-only",
    components: [{ id: "AU-GST-INPUT-TAXED", name: "GST", rateBps: 0, source: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/when-to-charge-gst-and-when-not-to/input-taxed-sales" }],
  }),
  freezeRule({
    id: "SG-GST-ZERO-RATED-EXPORTS-2026-11", version: "2026.11",
    countryCode: "SG", currencyCode: "SGD", taxName: "GST",
    treatment: "zero-rated", taxCategoryId: "SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-to-charge-goods-and-services-tax-%28gst%29",
    sourceAuthority: "Singapore Inland Revenue Authority",
    scope: "country", coverage: "exports-of-goods-and-qualifying-international-services-only",
    components: [{ id: "SG-GST-ZERO", name: "GST", rateBps: 0, source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-to-charge-goods-and-services-tax-%28gst%29" }],
  }),
  freezeRule({
    id: "SG-GST-EXEMPT-FINANCIAL-SERVICES-2026-11", version: "2026.11",
    countryCode: "SG", currencyCode: "SGD", taxName: "GST",
    treatment: "exempt", taxCategoryId: "SG_EXEMPT_FINANCIAL_SERVICES",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-is-gst-not-charged/supplies-exempt-from-gst",
    sourceAuthority: "Singapore Inland Revenue Authority",
    scope: "country", coverage: "exempt-financial-services-category-only",
    components: [{ id: "SG-GST-EXEMPT", name: "GST", rateBps: 0, source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-is-gst-not-charged/supplies-exempt-from-gst" }],
  }),
  freezeRule({
    id: "SG-GST-OUT-OF-SCOPE-OVERSEAS-GOODS-2026-11", version: "2026.11",
    countryCode: "SG", currencyCode: "SGD", taxName: "GST",
    treatment: "out-of-scope", taxCategoryId: "SG_OUT_OF_SCOPE_OVERSEAS_TO_OVERSEAS_GOODS",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/basics-of-gst/goods-and-services-tax-%28gst%29-what-it-is-and-how-it-works",
    sourceAuthority: "Singapore Inland Revenue Authority",
    scope: "country", coverage: "goods-delivered-from-overseas-to-overseas-only",
    components: [{ id: "SG-GST-OUT-OF-SCOPE", name: "GST", rateBps: 0, source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/basics-of-gst/goods-and-services-tax-%28gst%29-what-it-is-and-how-it-works" }],
  }),
  freezeRule({
    id: "GB-VAT-REDUCED-DOMESTIC-FUEL-POWER-2026-11", version: "2026.11",
    countryCode: "GB", currencyCode: "GBP", taxName: "VAT",
    treatment: "reduced", taxCategoryId: "GB_REDUCED_DOMESTIC_FUEL_POWER",
    rateBps: 500, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2011-01-04", effectiveTo: null,
    reviewedOn: "2026-11-20",
    source: "https://www.gov.uk/charge-reclaim-record-vat",
    sourceAuthority: "UK HM Revenue & Customs",
    scope: "country", coverage: "reduced-rate-domestic-fuel-power-only",
    components: [{ id: "GB-VAT-REDUCED-DOMESTIC-FUEL-POWER", name: "VAT", rateBps: 500, source: "https://www.gov.uk/charge-reclaim-record-vat" }],
  }),
  freezeRule({
    id: "GB-VAT-ZERO-RATED-BOOKS-PRINTED-MATTER-2026-11", version: "2026.11",
    countryCode: "GB", currencyCode: "GBP", taxName: "VAT",
    treatment: "zero-rated", taxCategoryId: "GB_ZERO_RATED_BOOKS_PRINTED_MATTER",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.gov.uk/guidance/zero-rating-books-and-printed-matter-for-vat-notice-70110",
    sourceAuthority: "UK HM Revenue & Customs", scope: "country",
    coverage: "qualifying-books-and-printed-matter-only; statutory-exclusions-apply",
    components: [{ id: "GB-VAT-ZERO-BOOKS", name: "VAT", rateBps: 0, source: "https://www.gov.uk/guidance/zero-rating-books-and-printed-matter-for-vat-notice-70110" }],
  }),
  freezeRule({
    id: "GB-VAT-ZERO-RATED-CHILDRENS-CLOTHING-2026-11", version: "2026.11",
    countryCode: "GB", currencyCode: "GBP", taxName: "VAT",
    treatment: "zero-rated", taxCategoryId: "GB_ZERO_RATED_CHILDRENS_CLOTHING",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.gov.uk/guidance/vat-rates-on-different-goods-and-services",
    sourceAuthority: "UK HM Revenue & Customs", scope: "country",
    coverage: "qualifying-childrens-clothing-and-footwear-only; age-and-garment-conditions-apply",
    components: [{ id: "GB-VAT-ZERO-CHILDRENS-CLOTHING", name: "VAT", rateBps: 0, source: "https://www.gov.uk/guidance/vat-rates-on-different-goods-and-services" }],
  }),
  freezeRule({
    id: "GB-VAT-EXEMPT-ELIGIBLE-EDUCATION-2026-11", version: "2026.11",
    countryCode: "GB", currencyCode: "GBP", taxName: "VAT",
    treatment: "exempt", taxCategoryId: "GB_EXEMPT_ELIGIBLE_BODY_EDUCATION",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.gov.uk/guidance/vat-on-education-and-vocational-training-notice-70130",
    sourceAuthority: "UK HM Revenue & Customs", scope: "country",
    coverage: "qualifying-education-by-eligible-body-only; eligibility-and-supply-conditions-apply",
    components: [{ id: "GB-VAT-EXEMPT-EDUCATION", name: "VAT", rateBps: 0, source: "https://www.gov.uk/guidance/vat-on-education-and-vocational-training-notice-70130" }],
  }),
  freezeRule({
    id: "CA-GST-ZERO-RATED-EXPORTS-2026-11", version: "2026.11",
    countryCode: "CA", currencyCode: "CAD", taxName: "GST/HST",
    treatment: "zero-rated", taxCategoryId: "CA_ZERO_RATED_EXPORTS",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1991-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-imports-exports.html",
    sourceAuthority: "Canada Revenue Agency", scope: "country",
    coverage: "qualifying-exported-goods-and-services-only; statutory-export-conditions-apply",
    components: [{ id: "CA-GST-HST-ZERO-EXPORT", name: "GST/HST", rateBps: 0, source: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-imports-exports.html" }],
  }),
  freezeRule({
    id: "CA-GST-EXEMPT-FINANCIAL-SERVICES-2026-11", version: "2026.11",
    countryCode: "CA", currencyCode: "CAD", taxName: "GST/HST",
    treatment: "exempt", taxCategoryId: "CA_EXEMPT_FINANCIAL_SERVICES",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1991-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-type-supply.html",
    sourceAuthority: "Canada Revenue Agency", scope: "country",
    coverage: "qualifying-financial-services-only; statutory-definition-and-exceptions-apply",
    components: [{ id: "CA-GST-HST-EXEMPT-FINANCIAL", name: "GST/HST", rateBps: 0, source: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-type-supply.html" }],
  }),
  freezeRule({
    id: "AE-VAT-ZERO-RATED-QUALIFYING-HEALTHCARE-2026-11", version: "2026.11",
    countryCode: "AE", currencyCode: "AED", taxName: "VAT",
    treatment: "zero-rated", taxCategoryId: "AE_ZERO_RATED_QUALIFYING_HEALTHCARE",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2018-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://mof.gov.ae/en/public-finance/tax/value-added-tax-vat/",
    sourceAuthority: "UAE Ministry of Finance", scope: "country",
    coverage: "qualifying-healthcare-services-and-related-goods-only; statutory-provider-and-service-conditions-apply",
    components: [{ id: "AE-VAT-ZERO-HEALTHCARE", name: "VAT", rateBps: 0, source: "https://mof.gov.ae/en/public-finance/tax/value-added-tax-vat/" }],
  }),
  freezeRule({
    id: "AE-VAT-ZERO-RATED-QUALIFYING-EDUCATION-2026-11", version: "2026.11",
    countryCode: "AE", currencyCode: "AED", taxName: "VAT",
    treatment: "zero-rated", taxCategoryId: "AE_ZERO_RATED_QUALIFYING_EDUCATION",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2018-01-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://mof.gov.ae/en/public-finance/tax/value-added-tax-vat/",
    sourceAuthority: "UAE Ministry of Finance", scope: "country",
    coverage: "qualifying-education-services-and-related-goods-only; statutory-provider-and-service-conditions-apply",
    components: [{ id: "AE-VAT-ZERO-EDUCATION", name: "VAT", rateBps: 0, source: "https://mof.gov.ae/en/public-finance/tax/value-added-tax-vat/" }],
  }),
  freezeRule({
    id: "SG-GST-EXEMPT-RESIDENTIAL-PROPERTY-2026-11", version: "2026.11",
    countryCode: "SG", currencyCode: "SGD", taxName: "GST",
    treatment: "exempt", taxCategoryId: "SG_EXEMPT_RESIDENTIAL_PROPERTY",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "1994-04-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-to-charge-goods-and-services-tax-%28gst%29",
    sourceAuthority: "Singapore Inland Revenue Authority", scope: "country",
    coverage: "sale-and-lease-of-residential-properties-only; statutory-residential-use-conditions-apply",
    components: [{ id: "SG-GST-EXEMPT-RESIDENTIAL", name: "GST", rateBps: 0, source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-to-charge-goods-and-services-tax-%28gst%29" }],
  }),
  freezeRule({
    id: "SG-GST-EXEMPT-INVESTMENT-PRECIOUS-METALS-2026-11", version: "2026.11",
    countryCode: "SG", currencyCode: "SGD", taxName: "GST",
    treatment: "exempt", taxCategoryId: "SG_EXEMPT_INVESTMENT_PRECIOUS_METALS",
    rateBps: 0, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2012-10-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-to-charge-goods-and-services-tax-%28gst%29",
    sourceAuthority: "Singapore Inland Revenue Authority", scope: "country",
    coverage: "qualifying-investment-precious-metals-only; statutory-purity-and-market-trading-conditions-apply",
    components: [{ id: "SG-GST-EXEMPT-IPM", name: "GST", rateBps: 0, source: "https://www.iras.gov.sg/taxes/goods-services-tax-%28gst%29/charging-gst-%28output-tax%29/when-to-charge-goods-and-services-tax-%28gst%29" }],
  }),
  freezeRule({
    id: "GB-VAT-REVERSE-CHARGE-CONSTRUCTION-STANDARD-2026-11", version: "2026.11",
    countryCode: "GB", currencyCode: "GBP", taxName: "VAT reverse charge",
    treatment: "reverse-charge", taxCategoryId: "GB_REVERSE_CHARGE_CONSTRUCTION_STANDARD",
    rateBps: 2000, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2021-03-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.gov.uk/guidance/how-to-use-the-vat-reverse-charge-if-you-supply-building-and-construction-services",
    sourceAuthority: "UK HM Revenue & Customs", scope: "country",
    coverage: "standard-rated-construction-industry-scheme-supplies-only; recipient-vat-registration-cis-and-end-user-conditions-apply",
    components: [{ id: "GB-VAT-RC-CONSTRUCTION", name: "Recipient-accounted VAT", rateBps: 2000, source: "https://www.gov.uk/guidance/how-to-use-the-vat-reverse-charge-if-you-supply-building-and-construction-services" }],
  }),
  freezeRule({
    id: "GB-VAT-REVERSE-CHARGE-CONSTRUCTION-REDUCED-2026-11", version: "2026.11",
    countryCode: "GB", currencyCode: "GBP", taxName: "VAT reverse charge",
    treatment: "reverse-charge", taxCategoryId: "GB_REVERSE_CHARGE_CONSTRUCTION_REDUCED",
    rateBps: 500, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2021-03-01", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://www.gov.uk/guidance/how-to-use-the-vat-reverse-charge-if-you-supply-building-and-construction-services",
    sourceAuthority: "UK HM Revenue & Customs", scope: "country",
    coverage: "reduced-rated-construction-industry-scheme-supplies-only; recipient-vat-registration-cis-and-end-user-conditions-apply",
    components: [{ id: "GB-VAT-RC-CONSTRUCTION-REDUCED", name: "Recipient-accounted VAT", rateBps: 500, source: "https://www.gov.uk/guidance/how-to-use-the-vat-reverse-charge-if-you-supply-building-and-construction-services" }],
  }),
  freezeRule({
    id: "AE-VAT-REVERSE-CHARGE-PRECIOUS-METALS-2026-11", version: "2026.11",
    countryCode: "AE", currencyCode: "AED", taxName: "VAT reverse charge",
    treatment: "reverse-charge", taxCategoryId: "AE_REVERSE_CHARGE_PRECIOUS_METALS_STONES",
    rateBps: 500, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2025-02-15", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://tax.gov.ae/Datafolder/Files/Legislation/Cabinet-Decision-No-127-of-2024-on-Reverse-Charge-Mechanism-for-Precious-Metals.pdf",
    sourceAuthority: "UAE Federal Tax Authority", scope: "country",
    coverage: "qualifying-precious-metals-stones-and-jewelry-only; recipient-registration-resale-or-manufacturing-intent-and-pre-supply-declarations-required",
    components: [{ id: "AE-VAT-RC-PRECIOUS-METALS", name: "Recipient-accounted VAT", rateBps: 500, source: "https://tax.gov.ae/Datafolder/Files/Legislation/Cabinet-Decision-No-127-of-2024-on-Reverse-Charge-Mechanism-for-Precious-Metals.pdf" }],
  }),
  freezeRule({
    id: "AE-VAT-REVERSE-CHARGE-ELECTRONIC-DEVICES-2026-11", version: "2026.11",
    countryCode: "AE", currencyCode: "AED", taxName: "VAT reverse charge",
    treatment: "reverse-charge", taxCategoryId: "AE_REVERSE_CHARGE_ELECTRONIC_DEVICES",
    rateBps: 500, verified: true, reviewedBy: "Plivex tax rule review",
    effectiveFrom: "2023-10-30", effectiveTo: null, reviewedOn: "2026-11-20",
    source: "https://tax.gov.ae/Datafolder/Files/Legislation/Cabinet%20Decision%20No.%2091%20of%202023%20res%20-%20for%20publishing.pdf",
    sourceAuthority: "UAE Ministry of Finance", scope: "country",
    coverage: "specified-electronic-devices-supplied-between-registered-recipients-for-resale-or-production-only; recipient-declaration-required",
    components: [{ id: "AE-VAT-RC-ELECTRONIC-DEVICES", name: "Recipient-accounted VAT", rateBps: 500, source: "https://tax.gov.ae/Datafolder/Files/Legislation/Cabinet%20Decision%20No.%2091%20of%202023%20res%20-%20for%20publishing.pdf" }],
  }),
]);

const validDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

/**
 * @param {string} countryCode
 * @param {{ treatment:string, taxCategoryId:string, asOfDate:string, jurisdictionId?:string | null }} options
 */
export function getSharedTaxTreatmentRuleSet(countryCode, options = {}) {
  const { treatment, taxCategoryId, asOfDate, jurisdictionId } = options;
  const code = String(countryCode || "").toUpperCase();
  if (!validDate(asOfDate)) return { ok: false, code: "INVALID_TAX_DATE" };
  const rule = TREATMENT_RULES.find((candidate) =>
    candidate.countryCode === code
    && candidate.treatment === treatment
    && candidate.taxCategoryId === taxCategoryId
    && candidate.verified === true
    && candidate.effectiveFrom <= asOfDate
    && (!candidate.effectiveTo || asOfDate <= candidate.effectiveTo)
  );
  if (!rule) return { ok: false, code: "UNSUPPORTED_TAX_CATEGORY" };
  if (rule.scope !== "country" && rule.jurisdictionId !== jurisdictionId) {
    return { ok: false, code: "JURISDICTION_RULE_REQUIRED" };
  }
  return {
    ok: true,
    rule: {
      ...rule,
      jurisdictionId: rule.jurisdictionId || jurisdictionId || code,
      components: rule.components.map((component) => ({ ...component })),
    },
  };
}
