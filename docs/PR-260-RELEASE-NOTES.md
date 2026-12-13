# PR 260 release notes

## GSTR-2B accountant review

In India Main Workspace, open GST returns and reconciliation, select the return period and preview the GST Portal GSTR-2B document file. The preview keeps eligible regular B2B invoices in the existing import path and lists identifiable excluded documents separately. It provides a review CSV for amendments, credit and debit notes, ISD, imports and e-commerce entries when the file contains recognizable document numbers. Unknown sections are shown for portal review.

The exception CSV remains available after the eligible rows are imported, until the file or period is changed. It is an accountant review file. Review-only rows stay outside the ITC worksheet. Official portal format variants and statutory ITC acceptance remain UNVERIFIED.

## Automation approvals and security

Open Team & approvals → Automation approvals to review proposed CRM changes. The database rechecks the automation rule and the rule author's current workspace membership, role, scope and request permission before creating a lead qualification proposal and again when an administrator approves it. Previously queued proposals become stale if their authority has changed. Rejection, independent approval, retry handling and the audit trail use the existing CRM approval records.

Supabase Auth leaked-password protection remains a hosted release gate. It requires Supabase Pro or higher. When the project has that service plan, use the project's Auth settings to enable leaked-password protection. Verify with a disposable email/password test account in staging, then recheck the Security Advisor for the intended deployment. The branch does not change organization billing, hosted Auth settings or customer passwords.

## Enterprise offer

Enterprise starts at ₹19,999 per month in India, plus applicable tax. The other six supported countries receive a quote in their workspace currency. The contract records the agreed price, currency, dates and approving operator. The feature bundle covers multi-entity reports, advanced approvals, audit/export and security setup. Provider-specific SSO availability belongs in the signed offer.

The versioned entitlement key is `enterprise_contract` version 1. A reviewed, active workspace contract can be registered through the existing service-only contract registry. A quote link opens a draft email to the existing Plivex support address. Free, Basic and Pro checkout continue through their existing price objects. In particular, `enterprise_yearly` remains the legacy India Pro Yearly checkout ID. A signed contract and hosted activation are UNVERIFIED.

## Current scope

Further e-invoice and e-way bill development, live bank feeds and bank provider verification are deferred by the owner. Existing invoice and bank statement flows continue to be covered by regression tests.

## Branch verification

The 967 global regression tests, the two focused browser cases, lint, type checking, the unified build and the delivery tracker checks passed locally. Disposable PostgreSQL fixtures passed for GSTR-2B recipient and period validation, duplicate import handling, revoked automation authority, and active or expired Enterprise contracts. Hosted verification is still required for production acceptance.
