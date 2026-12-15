# UAE HR & Payroll implementation notes

## Scope boundary
- UAE employee records and statutory treatment are separate from India's PF/ESI/PT/TDS model.
- Employee records no longer require a Plivex login; self-service access remains an optional later association.
- Mainland MOHRE, DIFC, ADGM and other free-zone employment frameworks are represented separately. The generic mainland gratuity helper must not be applied to DIFC/ADGM or other frameworks.
- UAE national and GCC national pension treatment is not guessed. Effective-dated statutory rules require an independent reviewer and authoritative source before any calculation may consume them.
- Other countries must use an employee-payroll provider whose coverage is explicitly verified. Existing invoice tax providers and the RelTax contractor calculator are not employee payroll providers.

## Implemented in this foundation
- UAE profile data model for framework, worker category, contract type, hire/termination dates, basic salary, fixed allowances, contracted hours and unpaid absence.
- UAE payroll item ledger for earning, deduction, overtime and advance-repayment inputs.
- Effective-dated, source-attributed, independently verifiable statutory-rule records.
- Standard federal private-sector expatriate gratuity helper: one-year eligibility threshold, 21 days per year for the first five years, 30 days per later year, pro-rata service, unpaid-absence exclusion and 24-month basic-wage cap.

## Explicitly not production-ready
- WPS/SIF export is intentionally not emitted until an employer/bank-specific current file specification, employee bank identifiers and establishment identifiers are securely configured and validated. A generic CSV would risk rejected or misdirected payroll.
- UAE national/GCC pension calculations, Abu-dhabi/Sharjah-specific rules, savings-scheme participation, overtime premiums, leave encashment, final settlement deductions, payroll approval/finalization and accounting posting need their own verified effective-dated rule sets and integration tests before use.
- No employee salary calculation is stored in a shared 30-day cache. The 30-day refresh policy applies only to public statutory reference data, with earlier invalidation when a source changes.
