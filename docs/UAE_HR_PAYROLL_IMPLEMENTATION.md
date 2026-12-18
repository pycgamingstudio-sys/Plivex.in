# UAE HR & Payroll implementation notes

## Scope
- UAE has a dedicated Plivex HR data model and payroll preview path; it does not reuse Indian PF/ESI/PT/TDS rules.
- Employee records do not require a Plivex login.
- Mainland MOHRE, DIFC, ADGM and other free-zone frameworks are separately represented.
- Other countries must use employee-payroll APIs with verified country, worker and jurisdiction coverage. Existing invoice tax providers and the RelTax contractor calculator are not treated as employee payroll providers.

## Implemented on this branch
- UAE employee profile records, unique employee codes, contract type, hire/termination dates, basic salary and fixed allowances.
- Permission-checked RPC for creating non-login UAE employees.
- Variable earning, deduction, overtime and advance-repayment records with effective dates and audit events.
- Permission-checked read-only monthly base-pay preview, guarded against partial-month employment. It clearly excludes attendance adjustments and statutory deductions.
- UAE employee document expiry records for passport, Emirates ID, residence visa, work permit, labour contract and medical insurance, with 30-day/expired UI alerts. Document numbers and file contents are deliberately not stored by this feature.
- Federal private-sector expatriate mainland gratuity estimate helper, limited to the standard full-time worker case and based on basic wage, pro-rata service, unpaid absence and the two-year wage cap.
- Source-attributed, effective-dated statutory-rule storage, with no default rates guessed or auto-applied.
- Pension employee classification captures the scheme, exact law cohort, first-ever insured date, registration status and employment sector. A pension preview matches those values to a fresh, independently reviewed rule and remains preview-only.
- WPS provider-neutral setup supports approved partner API or partner SIF-file mode, separate specification review, partner employee references (not full bank details), second-person payout-reference verification and payroll batch preparation states.

## Payroll run integration added in People & Work Part 4

- UAE payroll runs are now created through a country-specific RPC and use the shared payroll approval, journal-posting and payslip-publication workflow.
- A run requires an active UAE workspace, distinct active expense/liability accounts, a first-of-month period, a payroll profile for every active UAE employee in the period, and an employment contract covering the full month.
- Calculation includes basic salary, fixed allowances and effective-period earning/deduction/overtime items. Pay-item writes are idempotent for safe retries.
- UAE/GCC nationals require a registered pension profile and a fresh, independently reviewed statutory rule matching the worker's law cohort, scheme, sector, first-insured date and effective period. Missing or unmatched rules block the run. Expatriate pension is not guessed.
- Calculated payslips are included in the shared approval snapshot. Finalization posts through the existing accounting journal path and publishes payslips. Employees without HR manager permission can read only their own published payslips.
- WPS provider and payout-reference review can prepare a readiness batch after payroll finalization. A provider in sandbox remains in awaiting_provider_activation; this is not a transmission state.
- Independent accountants with hr.rules receive a separate sanitized review queue for pension rules, WPS provider specifications, masked payout references and batch status. It omits credential secret references and provider employee references; salary profiles and full payroll items remain manager-only.
- UAE payroll runs require an AED workspace base currency. A database guard rejects UAE payroll runs in another currency and locks country/base-currency changes after UAE payroll history exists.

### Explicit payroll boundaries
- The UAE monthly run does not yet apply attendance adjustments, paid/unpaid leave accrual or encashment, statutory overtime calculations, partial-month proration or final settlement.
- Manual overtime pay items are entered as amounts; the application does not infer a statutory overtime multiplier.
- The gratuity preview is shown only for the MOHRE mainland framework and remains an indicative preview, not a final-settlement computation. DIFC, ADGM and other free-zone gratuity/leave rules need their own reviewed implementations.
- WPS remains metadata-only: no SIF generation, API submission, bank transfer, reconciliation or provider activation is performed.
- India remains a separate configurable monthly rule engine. Its rates and formulas are workspace-configured and accountant-verified; it does not claim full progressive TDS/slab or all-state statutory coverage.
- US, UK, Canada, Australia and Singapore payroll calculations remain disabled until reviewed country-specific employee payroll rules and integrations are implemented.

## Legal implementation boundaries
- Federal Decree-Law No. 33 of 2021 Article 51 describes gratuity for eligible full-time foreign workers: 21 days' basic wage per year for the first five years, 30 days for later years, pro-rata partial years after one year, exclusion of unpaid absence, and a two-year wage cap. The helper is not applied to UAE nationals, GCC nationals, DIFC, ADGM, other free zones or non-full-time work patterns.
- GPSSA pension rules are now modeled by scheme, worker category, employment sector, first-ever insured date, effective dates, salary basis, contribution floor/cap, employee/employer rates and government-support threshold. A pension preview requires a current (30-day) source check and a separate reviewer; it never silently posts a deduction to payroll.
- GPSSA confirms Federal Law No. 57 of 2023 applies to first-time insured Emiratis from 31 October 2023 in the listed emirates/sectors, while people already insured under Federal Law No. 7 of 1999 remain under that law even when changing employer. Abu Dhabi and Sharjah have separate scheme boundaries. These cohorts must be recorded from verified employee history, not inferred from current hire date.
- For GPSSA private-sector cohorts, the Authority publishes different contribution/salary bases under Laws 7/1999 and 57/2023. The rule model stores these separately instead of baking one rate into code. The 2023-law page describes an 11% insured share, 15% employer share and government support below the stated salary threshold; the 1999-law page describes a 5% insured share and 15% employer share, with government support for private-sector employers. Rates and salary limits must be keyed to the exact law/cohort and independently checked before use.
- WPS is mandatory for covered private-sector employers and uses MOHRE-approved banks, financial institutions and exchange houses. The 2026 MOHRE upgrade describes direct API-based data exchange between the Ministry and authorised institutions, but does not publish a generic third-party SIF/API schema. The implementation therefore stores provider-specific API/file mode, spec version, HTTPS source, reviewer and secret reference, plus batch lifecycle and employee provider references. It does not invent a universal SIF file or mark an uncontracted provider active.

## Not production-ready / remaining work
- Live WPS adapter implementation against one contracted MOHRE-approved provider's current API or SIF specification, employer establishment identifiers, partner certification, bank/agent-specific validation and reconciliation. Batch preparation is metadata-only; it does not generate a SIF file or send wages. The provider-neutral data contract is in place; partner credentials and certification are not.
- Verified rule records and complete coverage for GPSSA Federal Law 7/1999 and 57/2023 cohorts, Abu Dhabi Pension Fund, Sharjah Social Security Fund and GCC extensions. The engine now has cohort/rule matching and fails closed when a matching verified rule is absent; it does not fabricate the rule catalogue.
- DIFC/ADGM and other free-zone gratuity and leave rules; savings-scheme participation.
- Attendance-based salary adjustments, statutory overtime calculations, leave accrual/encashment, partial-period proration and final settlement for UAE.
- Framework-specific DIFC/ADGM/free-zone gratuity and leave rules.
- Live WPS adapter implementation against one contracted MOHRE-approved provider's current API or SIF specification, employer establishment identifiers, partner certification, bank/agent-specific validation and reconciliation.
- Recruitment, onboarding workflow, performance and training modules.
- Other-country employee-payroll API provider selection and contract tests; tax/invoice APIs are not substituted.
- Current-head PostgreSQL migration replay, payroll integration, static tests, lint, typecheck, build and CodeQL have passed on code head c632197d. Desktop/mobile browser acceptance remains the final verification gate before merge or deployment.

## Cache policy
Only public statutory reference data may use a 30-day freshness window, with earlier invalidation when official sources change. Expired or unverified rules fail closed. Employee salary calculations, personal records and WPS transactions are not stored in a shared 30-day cache.


## Official reference material used for the compliance model
- MOHRE WPS guidance and its approved financial-institution partners: https://www.mohre.gov.ae/en/guidance-and-awareness-portal-new/wages-protection-system.aspx
- MOHRE WPS October 2026 upgrade and API-based exchange context: https://www.mohre.gov.ae/en/media-center/news/28/10/2026/wage-protection-system-upgrade-provides-instant-service-and-enables-digital-transfer-of-workers-wages
- GPSSA Federal Law 57/2023 applicability and grandfathering explanation: https://www.gpssa.gov.ae/pages/en/media-center/news/gpssas-newly-published-federal-law-no-57-2023-now-available-website
- GPSSA contribution rates and contribution salary bases under Laws 7/1999 and 57/2023: https://gpssa.gov.ae/pages/en/media-center/news/gpssa-insureds-contribution-payment-may-be-extended-15th-day-each-month
