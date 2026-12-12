# PR 260 and Business OS release candidate

The release branch combines PR 260, Business OS, and the latest main branch checked at integration. Review it as a single change into main. PR 260 and the Business OS source branch remain available as independent references.

- The candidate preserves Main Workspace and the seven supported countries. It combines the existing mobile navigation with the new routes, GSTR-2B review, Enterprise quotes, and the lead automation approval queue.
- Invoice Desk keeps secure copy links and the main branch's PDF controls. WhatsApp sends remain subject to transactional template approval, current workspace permissions and daily limits. Nova keeps the main branch's document recall and provider fallback, alongside the Business OS tools and workspace budget.
- E-invoice, e-way bill development, live bank feeds and bank-provider verification remain deferred by the owner.

## Before release

- Check the candidate CI jobs and the disposable migration, rollback, and restore results on the review commit. Refresh the branch and re-run the checks if main changes.
- Confirm the deployment migration inventory against a staging database. The source repository already has a documented pair of migrations under version `20261129000100`. The repository replay validates them by path. Before deployment, confirm the hosting migration ledger and resolve any duplicate-version requirement through the approved migration process. See [migration audit](architecture/audits/2026-11-30-live-supabase-security-and-migration-baseline.md).
- Hosted verification is UNVERIFIED. Validate secure PDF links, GSTR-2B with a current portal file, and WhatsApp/Gemini with a test phone and consented samples. Follow the [phone checklist](../FINAL_REPORT.md#phone-friendly-checklist-before-merging).
- Supabase leaked-password protection remains a release check for the hosted project on Supabase Pro or above. Verify the setting with a disposable staging account and check the Security Advisor.
- Confirm the current checkout and existing customer entitlements with staging data before approving deployment. The Enterprise plan uses approved contracts.
