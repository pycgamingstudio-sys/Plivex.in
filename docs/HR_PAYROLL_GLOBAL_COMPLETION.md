# Global HR & Payroll completion — implementation notes

## Supported workspace countries
IN, US, GB, AE, CA, AU and SG are the currently targeted country set. Payroll is deliberately data-driven: no statutory rate is invented or copied from an unverified provider response. A country can calculate only when an independently reviewed, versioned, effective-dated ruleset exists.

## UAE rules
The standard expatriate end-of-service calculation is implemented in the shared engine using the Ministry of Human Resources and Emiratisation guidance: 21 days of basic wage for each of the first five years, 30 days for each later year, pro-rata service after the one-year eligibility threshold, exclusion of unpaid absence, and a cap of two years' wage. Part-time/job-sharing service is scaled by contracted annual hours. Emirati pension cases, DIFC/ADGM employment regimes and employers using the alternative savings scheme must not be routed through this standard expatriate calculation.

## Rule cache
Only public statutory rulesets are cached, for 30 days. Fresh cache is reusable. If a refresh fails after expiry, the old ruleset can be surfaced as degraded reference data but is marked non-finalizable. Employee salary records, payslips and WPS transactions are not shared-cache entries.

## Important completion boundary
This engine is a tested calculation foundation, not proof that all country payrolls are production-ready. Country-specific rulesets, WPS SIF export/validation and submission workflows, employee onboarding and documents, visa expiry, shifts/overtime, recruitment, performance/training, employee self-service, permissions and full UI integration still require implementation and country-by-country legal verification. Do not enable payroll finalization for a country until those items and its statutory rules are verified.
