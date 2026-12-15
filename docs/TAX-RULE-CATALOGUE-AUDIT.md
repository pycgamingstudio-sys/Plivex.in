# Production tax-rule catalogue audit

**Audit date:** 2026-12-15  
**Source:** read-only queries against the Plivex Supabase production project's `global.tax_rule_versions` table. No production data was changed.

## Inventory

The table contains **88 versioned tax-rule records** across seven supported countries. All 88 rows were marked `verified`; there were no draft rows. Every row had a source URL, reviewer identity, review date and at least one tax component.

| Country | Records | What the records represent |
|---|---:|---|
| United States (US) | 53 | State/DC baselines plus two country-level records |
| Canada (CA) | 18 | Federal reference row and provincial/territorial GST/HST/PST/QST components |
| India (IN) | 8 | Five GST slab baselines and three CGST/SGST/IGST split baselines |
| United Kingdom (GB) | 3 | Standard, reduced and zero-rated VAT categories |
| UAE (AE) | 2 | Standard and zero-rated VAT categories |
| Australia (AU) | 2 | Standard GST and GST-free category |
| Singapore (SG) | 2 | Standard and zero-rated GST categories |
| **Total** | **88** | **Seven countries** |

All rows showed review date **2026-11-30** and reviewer **pycgamingstudio@gmail.com**. This is an owner publication/review attestation, not independent legal sign-off or a live check against government registration systems.

## Existing application use

The server-side `save-invoice` flow imports `resolveSupabaseTaxRule` and reads `global.tax_rule_versions`:

- India: each explicitly selected invoice GST slab is matched to a tax code such as `GST_5`, `GST_12`, `GST_18`, `GST_28`, `GST_CGST_9`, `GST_SGST_9` or `GST_IGST_18`. The selected row is stored in the invoice tax snapshot. Intra/inter-state split selection is handled separately.
- Canada: the resolver combines the selected destination province's published components and excludes the separate federal reference row to avoid double-counting.
- GB, AE, AU and SG: the resolver selects the effective country/treatment row.
- US: the code deliberately does not treat the database row as an automatic verified registry rule; it keeps the invoice in the manual calculation path.

## Source-quality improvements implemented in Part 1

The resolver now attributes Canadian provincial components to primary provincial sources:
- British Columbia PST: BC Laws, Provincial Sales Tax Act, section 34 (general 7% rate).
- Manitoba RST: Manitoba Finance, Retail Sales Tax (general 7%; calculated before GST).
- Saskatchewan PST: Saskatchewan eTax Services / Ministry of Finance (general 6%; GST excluded from PST base).
- Quebec QST: Revenu Québec's historical rate table (QST 9.975% since 2013-01-01).
- Federal GST/HST components continue to use CRA's current rate and place-of-supply page.

The resolver also fails closed for US rows, even if a caller tries to invoke it: the 53 state-level baselines are not complete destination tax calculations. The existing invoice flow's manual US path remains unchanged.

A production query also confirmed **all 88 records across all seven countries have `baselineOnly: true`** in their components. These records are rate baselines, not product/service taxability or customer eligibility decisions. The resolver now preserves this flag in returned components and invoice snapshots instead of dropping it.

A historical date gap was found in Nova Scotia: the published 14% HST row begins on 2020-01-01, but CRA states the 14% rate took effect on 2025-04-01 (the prior rate was 15%). Because published rule rows are immutable, the resolver now refuses Nova Scotia invoices dated before 2025-04-01 rather than silently applying 14% to the earlier period. A reviewed historical version must be added through a future versioned publication workflow.

## Quality and coverage findings

1. **US — 53 records need stronger source/coverage evidence before automatic use.** All 53 cite `https://www.taxadmin.org/state-tax-agencies`, which is a directory of state tax agencies rather than the primary state authority page establishing each specific rate. The records represent state-level baselines; they do not encode county, city, district or other local rates, product taxability, sourcing, nexus or collection obligation. A 0% state component does not prove that no local tax applies.
2. **Canada — provincial primary sources should be attached.** The province rows use the general CRA rate page as their source URL, including rows for PST/QST. Before treating each provincial component as independently source-verified, add the relevant provincial revenue authority source and review the effective date.
3. **India — 8 rows are not 88 India rules.** They represent rate/split baselines. CBIC's current rate table is HSN/SAC-specific and includes both current 12% and 28% schedule entries, plus omitted entries; the existence of a generic `GST_12` or `GST_28` baseline does not establish that rate for an arbitrary invoice item. The 56th GST Council's rate rationalisation took effect for most goods/services on 2025-09-22, with stated exceptions and subsequent notifications. The 57th meeting in October 2026 primarily recommended process/compliance reforms; recommendations must not be treated as notified tax rates. The existing invoice flow resolves the user's explicitly selected slab; it does not infer the correct slab from an item description or HSN/SAC.
4. **Meaning of verified.** The database status is a controlled publication state with an owner reviewer identity. It must not be described as GSTN/IRS/HMRC/FTA/CRA/ATO/IRAS validation, nor as proof of seller registration or tax eligibility.
5. **US rates remain baseline-only.** No automatic US tax calculation is permitted until official rate sources, local jurisdiction coverage, product taxability, sourcing and nexus logic are represented.
6. **Static code catalogue differs from the database.** `src/global/tax/tax-rule-registry.js` is a narrow source-controlled fallback/catalogue and does not contain all 88 production rows. The server resolver is the current database-backed path.

## India source timeline

- CBIC current GST goods/services schedule: https://cbic-gst.gov.in/gst-goods-services-rates.html
- GST Council 56th meeting recommendations (rate rationalisation): https://gstcouncil.gov.in/en/recommendations-56th-meeting-gst-council-held-new-delhi
- Official 56th meeting FAQ: https://gstcouncil.gov.in/sites/default/files/2025-09/faq_0.pdf
- Official CBIC Notification 01/2026-Central Tax (Rate), effective 2026-05-01: https://taxinformation.cbic.gov.in/view-pdf/1010641/ENG/Notifications
- GST Council 57th meeting recommendations (2026-10-08): https://www.pib.gov.in/PressReleasePage.aspx?PRID=2320934

The current CBIC table confirms that 12% and 28% still apply to specified HSN entries; do not remove these rate baselines globally. A product-level catalogue must instead map exact HSN/SAC entries, descriptions, exemptions, cess and effective periods from notifications. The 40% special-rate recommendation from 2025 also needs exact notified schedule applicability before it is added as a generic selectable baseline.

## Safe next steps

- Keep US on manual review until primary state sources and destination-local calculation inputs are available.
- Add and verify province-specific primary sources for Canadian PST/QST components.
- Keep India slab selection explicit; build any future HSN/SAC applicability catalogue only from CBIC/GST Council notifications and official schedules, with effective dates and source references.
- Keep invoice snapshots immutable and preserve the resolved tax-code/version/source on each issued invoice.
- Do not bulk-edit or republish production rows from this audit. Any correction should be a reviewed, versioned migration with regression tests.
