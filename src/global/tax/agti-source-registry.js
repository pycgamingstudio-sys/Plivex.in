/**
 * Official-source watchlist for Autonomous Global Tax Intelligence.
 * These are discovery/monitoring entry points, not a complete legal corpus.
 * A detected page change is a review candidate only; it never changes tax rules.
 */
export const AGTI_SOURCE_WATCHLIST_VERSION = "2026-12-06";

export const AGTI_OFFICIAL_SOURCES = Object.freeze([
  { key: "IN-CBIC-TAX-INFO", countryCode: "IN", jurisdiction: "IN", authority: "Central Board of Indirect Taxes and Customs", category: "notifications", url: "https://taxinformation.cbic.gov.in/", coverage: "Central indirect-tax notifications; state-specific interpretation still requires review." },
  { key: "IN-GST-COUNCIL", countryCode: "IN", jurisdiction: "IN", authority: "GST Council", category: "council-decisions", url: "https://gstcouncil.gov.in/cgst-rate-notification", coverage: "Council recommendations and central rate-notification index." },
  { key: "US-IRS-NEWSROOM", countryCode: "US", jurisdiction: "US-FEDERAL", authority: "Internal Revenue Service", category: "federal-guidance", url: "https://www.irs.gov/newsroom", coverage: "Federal tax announcements only; does not cover state or local sales-tax rates." },
  { key: "US-IRS-BUSINESS", countryCode: "US", jurisdiction: "US-FEDERAL", authority: "Internal Revenue Service", category: "business-guidance", url: "https://www.irs.gov/businesses", coverage: "Federal business-tax guidance only; state/local sales-tax rules remain jurisdiction-specific." },
  { key: "GB-VAT-RATES", countryCode: "GB", jurisdiction: "GB", authority: "HM Revenue & Customs", category: "vat-rates", url: "https://www.gov.uk/vat-rates", coverage: "Published UK VAT rates and scope notes." },
  { key: "GB-HMRC-UPDATES", countryCode: "GB", jurisdiction: "GB", authority: "HM Revenue & Customs", category: "official-updates", url: "https://www.gov.uk/government/organisations/hm-revenue-customs", coverage: "Official HMRC publications and updates." },
  { key: "AE-FTA", countryCode: "AE", jurisdiction: "AE", authority: "Federal Tax Authority", category: "tax-legislation", url: "https://tax.gov.ae/en/", coverage: "Federal UAE tax authority publications; verify the specific decision and effective date." },
  { key: "AE-MOF", countryCode: "AE", jurisdiction: "AE", authority: "UAE Ministry of Finance", category: "tax-policy", url: "https://mof.gov.ae/", coverage: "Federal tax policy and official announcements." },
  { key: "CA-CRA-GST-HST", countryCode: "CA", jurisdiction: "CA-FEDERAL", authority: "Canada Revenue Agency", category: "gst-hst-guidance", url: "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses.html", coverage: "Federal GST/HST guidance; province/territory rate and place-of-supply checks remain required." },
  { key: "CA-FINANCE-TAX", countryCode: "CA", jurisdiction: "CA-FEDERAL", authority: "Department of Finance Canada", category: "tax-policy", url: "https://www.canada.ca/en/department-finance/programs/tax-policy.html", coverage: "Federal tax policy announcements; provincial legislation requires separate review." },
  { key: "AU-ATO-GST", countryCode: "AU", jurisdiction: "AU", authority: "Australian Taxation Office", category: "gst-guidance", url: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst", coverage: "Australian GST guidance and official ATO updates." },
  { key: "AU-TREASURY-TAX", countryCode: "AU", jurisdiction: "AU", authority: "Australian Treasury", category: "tax-policy", url: "https://treasury.gov.au/policy-topics/taxation", coverage: "Federal tax policy and legislative announcements." },
  { key: "SG-IRAS-GST", countryCode: "SG", jurisdiction: "SG", authority: "Inland Revenue Authority of Singapore", category: "gst-guidance", url: "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)", coverage: "Singapore GST legislation, rates and administrative guidance." },
  { key: "SG-MOF-TAX", countryCode: "SG", jurisdiction: "SG", authority: "Ministry of Finance Singapore", category: "tax-policy", url: "https://www.mof.gov.sg/policies/taxes", coverage: "Government tax-policy and budget announcements." }
].map((source) => Object.freeze(source)));
