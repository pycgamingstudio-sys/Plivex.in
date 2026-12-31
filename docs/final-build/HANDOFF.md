# Goal
Extend Main Workspace for owners and invited employees.
Keep all changes on feature/final-build. Base d944364269df3eb8ba5ae118875475b052326d7f includes merged #440 and #411.

|Phase|State|Evidence|
|---|---|---|
|0 Instructions|Recorded|MASTER_PROMPT.md, PLAN.md|
|1 Design|Partial|910b8d16 and a82e12d5 build green. Remaining polish below|
|2 Onboarding|Partial|d63bc458 directory and checkpoint SQL replay green. UI build green at 2082ab49|
|3 Messages|Partial|a82e12d5 SQL and e706a327 unit suite green. SQL replay passed at 2082ab49|
|4 Plans and billing|Excluded by owner|Do not work on this phase|
|5 QA|Partial|a9070b4d passed all five hosted checks including 121 browser tests. PHONE.md remains unverified.|

## NEXT STEP
Check latest 5 workflows and review RELEASE.md. 24e04c79 preview and CodeQL green. CI blocked by main tag attribute order, fixed and 3 mobile scroll assertions passed in isolation. Production backup check 50635232555 requires a fresh backup. No release without owner confirmation. Keep plans and billing out.

## Decisions
- #1749D8 and pressed #123BB0 on white with rounded light tints and no gradients or top stripes for visual consistency.
- Bundled Plus Jakarta Sans for headings and numbers, Inter for body for reliable offline typography.
- Free, Plus (legacy Basic), Pro, Business and Enterprise are marks only. Keep the base logo intact and customer output neutral.
- Only participants may read private messages. No admin or Nova bypass because team membership alone conveys no private chat access.
- Main Workspace only. Preserve Nova, pricing, permissions, tax, ledger and seven countries. No live changes or merges. Sandbox only after gate.

- After 366ee23fb · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Phase 1 partial. Shared marks, cold shine, plan feedback, press styles, settings, first receipt and role-aware shortcuts. Existing fonts bundled. Provider pricing artwork intentionally unchanged. Remaining legacy buttons, sheets and public polish need review. Baseline Global Foundation CI, CodeQL and preview passed. New final-build-motion tests pending.

- After 910b8d16b · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Phases 2 and 3 audit in AUDIT.md. New scoped setup state, idempotent milestone events, member directory with owner-only contact exception. Disposable test checks five roles and outsider. Rollback following test. Phase 1 CodeQL, Global Foundation and preview green. CI and Validate pending.

- After d63bc4580 · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Owner supply type supplements existing business type. Keep current provisioner and editors. Home opens an optional checklist. Synthetic demo preview has no ledger effects. Profile reads a scoped directory. Existing reset endpoint skips invited accounts, so leave now reports failure honestly. Real leave, second workspace, full guided invoice handoff, end-to-end sync and confirmed first send remain unverified. Global Foundation passed at d63bc458 including workspace-setup.integration.sql, plus CodeQL and preview.

- After 56d44735d · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Four new tables. No direct message writes or service role reads. Active profile and membership required. Do not enable in production. Group audience is a snapshot. SQL replays and rolls back in CI. 56d44735 preview green. Global unit suite flagged 3 source contracts around checkbox markup and main element. Isolated consent and preserved scroll markup.

- After a82e12d53 · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Conversation UI lazy loaded. Group membership manually selected or role based. Bell, quiet hours, realtime plus refresh, announcements and replies. No automatic external sends. Record links, push delivery, vault accounting and automatic branch groups remain open. a82e12d5 Global Foundation CI passed including disposable workspace-conversations.integration.sql. CI global unit tests and builds passed through browser step.

- After bfda240b5 · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Undo for pins, bottom sheet touch grip, integer metric animation, 404/500/maintenance/offline surfaces and light People hub. Existing PWA icons preserved. Static server pages require host mapping. bfda240b hosted test expected five hub entries after adding Messages. Updated the count and asserted the real route. Preview and CodeQL passed.

- After e706a327e · [PR #495](https://github.com/pycgamingstudio-sys/Plivex.in/pull/495) · Attachments are limited to 1 MiB with signature checks and isolated bytes. Admin sees combined storage size only. Text and media are two operations. Quotas remain Phase 4. No malware scanning. Check RLS across record types and API surface. e706a327 Global Foundation CI including isolated SQL, preview and CodeQL green. CI unit suite and builds passed, browser pending.

- After 2082ab49 · Scope campaign field test and enforce confirmed self-leave with membership and privacy tests. Check hosted results on new SHA.

- After a9116bd9 · Bind departure to verified team endpoint and restrict atomic profile changes to service role. Check hosted results on new SHA.

- After 7204c040 · Carry scoped invoice drafts, require saved consent and opt in to quiet-aware background tab alerts. Check hosted results on new SHA.

- After 0facadb7 · Replace native confirmation with a keyboard-accessible draft dialog and localize setup controls. Check hosted results on new SHA.

- After a9070b4d · Protect checklist recovery and retry chat attachments without reposting delivered content. Check hosted results on new SHA.

- After bccf6f7b · Isolate nested profile dialogs and improve mobile setup focus, contrast and progress announcements. Check hosted results on new SHA.

- After 24e04c79 · Preserve mobile scroll markup and document release dependencies and recovery checks. Check hosted results on new SHA.

## UNVERIFIED
Full feature coverage, phone, 4G, accountant and provider testing. No local checkout. GitHub-only batches.
## Commands
npm ci --no-audit --no-fund
npm run dev
npm run verify:repo-hygiene
node scripts/verify-architecture-boundaries.mjs
npm run lint
npm run typecheck
npm run build
node --test src/components/ui/workspace.test.mjs src/lib/moduleRegistry.test.mjs

## RESUME PROMPT
Read AGENTS.md, enterprise-ui and final-build plans and handoffs.
Use feature/final-build only. Check head and hosted checks.
Follow the newest NEXT STEP and commit tested batches.
Never merge, deploy, log secrets or touch live providers.
Skip plans and billing per owner. Update evidence and next step.

Dec 26 · People & Work now explains invitation vs HR record. All six existing destinations retained. NEXT STEP verify 360px navigation and owner/invite flows on qa/seven-country-browser at 6c237f7c. Real phone unverified.

PR #500 · Four obsolete source assertions replaced with Main Workspace RPC, hub navigation, internal copy exclusion and lead currency checks. NEXT STEP rerun CI and compare browser results.

Dec 26 · Optional phone skip previously only cleared the field. It now validates tax details, clears the phone and advances using the same checkpoint as Continue. NEXT STEP verify run 51918740212 and PR checks. Physical devices unverified.

Dec 26 · Mobile HR weekday picker preserves the existing comma-separated values. Monthly schedule preflight covers dates and increasing bands on both sides. No tax rule changes. NEXT STEP gate on 51930707617 and PR checks. Statutory accuracy, devices and external filings remain unverified.

PR 503 live at 857a2ea. 51932881394 passed seven countries including contracts and leave. NEXT STEP check 51936894298 for narrow layout and search regressions. No new country access or billing changes. Physical phone and live filing remain unverified.

Dec 26 · Quick Create can overwrite initialized currency with an empty value on first mount. Delay route intent until workspace and profile agree. NEXT STEP compare mobile owner entry with direct load and PDF in isolated Chrome. Real owner phone unverified.

Dec 27 · CRM wrote pendingClient to an unscoped key but the builder read a scoped key. Pass only editable contact fields through one-use route state, checking user and workspace. Keep or replace populated drafts. Sales New must not reopen an issued invoice. NEXT STEP gate on CI and 360px Chrome. Preserve quotation conversion and direct resume.


Dec 27 · #506 deployed at 984706dd, Worker 52049386703, browser 52043401309. Bank date fields lacked names. Clear discarded file names and preserve retry on upload failure. NEXT STEP verify statement labels, rejected files and replacement previews at 360px on seven isolated countries. Real storage, phone, external delivery unverified.

The existing retry check requires clearing file, preview and request key together on success. Sync the native picker when file state becomes empty. NEXT STEP repeat CI and seven-country browser run.

Dec 27 · #507. Live signed-in Vault showed an empty list. Banking gave a membership warning even before report results. Separate loading, denied access and retryable failures. Keep backend permissions unchanged. NEXT STEP verify hosted checks and seven-country Chrome including Vault. Physical device and bank upload still outstanding.

CI 52077077732 asserted the obsolete blanket access warning. Replace that assertion with independent report state checks and a partial outage test. NEXT STEP rerun full CI.

#507 deployed at 62b18b38, run 52079089821. Seven-country run 52077677229 passed mobile, bank guards, Vault list, HR and PDFs. Payroll stopped at Business gate. Email, reminder, publisher and insights returned 503 in isolation. Live retry exposed workspace_not_found handling for text IDs. Show scoped open invoices with due dates when both ledger reports lack a workspace. Never translate a workspace ID into an unrelated ledger. NEXT STEP verify full supplier and customer ledger mapping before certifying reconciliation.

Dec 27 · Five explicit ledger links found. Keep open invoices separate. Text workspace reports require both local role and active ledger accounting access. Synthetic SQL checked USD 65 net payable and CAD 4.50 credit without a bill. NEXT STEP verify server migration, signed-in results and unlinked behavior. No automatic link creation or payment mutations.

Dec 28 · #509 deployed at d8a0c8e, hosted linked_party_reports version 20261227111216. Signed-in open invoices and linked ageing rendered. Restore 52099592421 succeeded through data restore and stopped replaying the old ordering patch. The historical local SQL and archived 20261028030245 use the same three target expressions with different guards. Keep the pair in identity review when the two file digests and hosted statement agree. No subscription changes. NEXT STEP check isolated rehearsal with the fresh encrypted backup and review remaining candidates.


### 28 Dec · GSTR-1 review
Review export now reads the buyer from the invoice snapshot like the portal mapper. No historical drafts rewritten. Five synthetic buyer cases passed in SQL. NEXT STEP replay the isolated November return and compare INV-004 recipient and classification with JSON before rollout.


### 29 Dec · Reports
UK live reproduced India GST warnings and duplicate GSTR-1 unlock on books CSV. Scope GST to IN. Books CSV uses the existing books permission and disables empty export. Pricing unchanged. NEXT STEP verify in UK and India.

### 29 Dec · Bank match labels
After confirmation the stored match ID is retained. Show the suggested label only while pending. NEXT STEP confirm both rows and check zero difference after reload.


### 2026-12-29 • Repeat invoice customers
Apply supabase/migrations/20261229100000_allow_repeat_invoice_customers.sql to replace the accidental one-invoice-per-client index. Check two separate PDF issues with the same client. Retrying an identical issue request must still be protected. No invoice data changes.


### Payroll reviewer access
Allow the existing accountant role to open the payroll assessment page. Server checks still enforce separation of duties. Track mobile and payroll release evidence in #520.

### India invoice customer matching
supabase/migrations/20261230070000_india_invoice_saved_customer.sql links new issues only on matching name and a unique workspace email. No client creation or historical edits. Test repeat A4 downloads against a saved India customer. Track in #520.

### Concurrent invoice export
Coalesce identical in-flight saves. Check parallel taps, failed retries and workspace changes. Browser-only guard, separate server retry checks remain in #520.

### Nova truncated responses
The existing next Gemini attempt receives a concise response instruction after MAX_TOKENS only. Preserve prompts, provider choices and limits. Verify stream reset and JSON completion. See #520.

### Phase 30 stock search
A search with zero matches now explains how to reset the filter. Keep the first-product prompt for an empty directory. See #520 for release evidence.

### Phase 30 quotation save
Wait for the server record ID before closing the quotation form. Verify persistence after reload and inspect the downloaded A4 quotation. #520
Apply supabase/migrations/20261230160000_workspace_quotation_notes.sql for the missing notes field. A missing column previously rejected even blank notes. Test a nonempty note after reloading.

### Phase 30 · Post-issue editing
Require an explicit new draft for edited issued invoice data. Preserve the original, confirm taxes again and issue separately only for a new sale. Check cancellation and stock totals in #520.

## 2026-12-31 · Invoice export quota

Initial issuance consumes one document via the existing trigger. For issued invoices each additional PDF download consumes one document through record_invoice_pdf_download. Apply the migration before deploying the UI. Check builder, sales and history downloads against the meter and verify invoice and stock counts stay unchanged. Browser handoff is the observable boundary. Drafts and quotation downloads retain their existing policy.
