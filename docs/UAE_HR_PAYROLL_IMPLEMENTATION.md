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

## Legal implementation boundaries
- Federal Decree-Law No. 33 of 2021 Article 51 describes gratuity for eligible full-time foreign workers: 21 days' basic wage per year for the first five years, 30 days for later years, pro-rata partial years after one year, exclusion of unpaid absence, and a two-year wage cap. The helper is not applied to UAE nationals, GCC nationals, DIFC, ADGM, other free zones or non-full-time work patterns.
- GPSSA contribution rules vary by applicable law, registration date, worker category and salary basis. The implementation does not hardcode a single pension rate.
- WPS is mandatory for covered private-sector employers, but an SIF export must match the current MOHRE and receiving-bank/exchange-house specifications. No generic SIF file is generated without verified current specifications and required employer/employee bank data.

## Not production-ready / remaining work
- WPS/SIF file generation, employer establishment identifiers, bank/agent-specific validation and reconciliation.
- Verified UAE pension/social-security rules by applicable law and worker cohort, including Abu Dhabi/Sharjah and GCC extensions where applicable.
- DIFC/ADGM and other free-zone gratuity and leave rules; savings-scheme participation.
- Attendance-based salary adjustments, statutory overtime calculations, leave accrual/encashment, final settlement and payroll locking/approval/journal posting for UAE.
- Secure document upload/storage and employee self-service access.
- Recruitment, onboarding workflow, performance and training modules.
- Other-country employee-payroll API provider selection and contract tests; tax/invoice APIs are not substituted.
- Full migration replay, integration, UI and browser validation must pass before merge or deployment.

## Cache policy
Only public statutory reference data may use a 30-day freshness window, with earlier invalidation when official sources change. Expired or unverified rules fail closed. Employee salary calculations, personal records and WPS transactions are not stored in a shared 30-day cache.
