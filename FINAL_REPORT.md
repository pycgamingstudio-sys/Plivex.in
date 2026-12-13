# Plivex Business OS delivery report

This is the working status of `feature/business-os`, based on PR #260. Only disposable databases, synthetic browser accounts and branch CI are used. Hosted application behavior is UNVERIFIED.

| Phase | Implementation on this branch | Verification |
| --- | --- | --- |
| 1. Projects and tasks | Projects, tasks, comments, watching, board/list, inline record panels, Home overdue count, workspace search, an opt-in invoice follow-up, and Nova task tools | Unit, database and browser checks passed. See TEST_REPORT.md for details. The Helpdesk database test also passed for the ticket link. |
| 2. Helpdesk | Staff tickets, customer history, portal conversations, private notes, tags, reply templates, deadlines, Home card, search and Nova drafts | Database isolation and retry checks passed. All 49 browser tests passed. Email/WhatsApp intake is PENDING CREDENTIALS. Hosted delivery is UNVERIFIED. |
| 3. Contracts and e-sign | Templates, versions, source links, signer approval, typed/drawn signing, signed PDF with audit certificate, Vault, Home, search and Nova | Disposable database, phone signing and PDF retry tests passed. Country legal validity and hosted storage are UNVERIFIED. Signing text is limited by the PDF font. |
| 4. Deep CRM | Pipelines, stages, scores, assignment, forecasts, lead capture and Nova sales questions | Browser suite and local database replay passed. Final GitHub database checks passed. Hosted capture is UNVERIFIED. |
| 5. Marketing | Consent, segmentation, templates, preview, scheduling, independent send approval, rate limits, unsubscribe and invoice attribution | Local database and regression checks passed. Live delivery and country review are UNVERIFIED. |
| 6. HR and payroll | Attendance, leave, India monthly payroll, independent approval, Books posting and published payslips | Branch tests passed. Real statutory assessments and hosted payroll are UNVERIFIED. |
| 7. Data import | CSV and Excel mapping, preview, duplicate detection, insert, batch history and approved rollback | Database and browser import flows passed. Real provider exports are UNVERIFIED. Overwrites pending. |
| 8. Automation builder | Seven Business OS events connected to rule preview, review tasks, retry history and Home | Local and GitHub database checks passed. Scheduled hosted worker UNVERIFIED. High-impact execution and overdue scheduler migration pending. |
| 9. Nova upgrade | Read-only business review, Hinglish commands, workspace token estimate budget and verified WhatsApp task count | SQL, unit and budget browser checks passed. General multi-step execution pending. Hosted model and WhatsApp delivery UNVERIFIED. |
| 10. Owner brief and alerts | Home summary and explained duplicate expense and missing invoice due-date alerts | Database isolation and regressions passed. Daily email and WhatsApp delivery pending. |
| 11. Financial intelligence | Existing cash forecast and health tools, ledger budgets, reconciled product and customer margin, claims and straight-line depreciation drafts | Disposable database tests passed. Margin coverage and hosted finance limitations are recorded in TEST_REPORT.md. |
| 12. Portals | Customer invoices, payment status, quotations, tickets and linked contract status. Approved suppliers can see purchase orders, goods-receipt counts and explicitly shared private files. | Isolated tests cover verified identity, separate client and supplier records, share and approval revocation, and file quarantine. Direct portal payment collection and hosted access are UNVERIFIED. |
| 13. Integrations | Developer Docs, scoped API keys with audited rotation and a bounded overlap, provider setup screens, existing signed inbound Shopify and custom webhooks with retry history. | Provider access is PENDING CREDENTIALS. IndiaMART, TradeIndia and Meta Lead Ads still need live adapters. Hosted delivery and payments are UNVERIFIED. |
| 14. Multi-entity consolidation | Financial Intelligence links to the existing entity trial balance, intercompany elimination review and FX reconciliation. | Disposable SQL verifies entity scope, eliminations and FX. Posting intercompany transactions from this screen is open. Hosted close and statutory reporting are UNVERIFIED. |
| 15. Enterprise security | Permission-checked Main Workspace audit viewer, optional authenticator setup, other-device sign-out, opt-in company sign-in and explicit policies for server-only tables. | Disposable audit isolation and restore passed. Hosted SSO, mandatory MFA, password leak checks, scheduled backups and a hosted restore drill are UNVERIFIED. OIDC setup still needs provider validation. |
| 16. Mobile and industry templates | Installable workspace shell, offline recovery screen and safe task form retry. Retail, wholesale, services and manufacturing choices reuse existing onboarding. | Offline queued attendance and sync across devices, automatic industry setup of accounting and operational records, and the under-five-minute target are UNVERIFIED. |

The approved pages use the existing Workspace navigation. Contracts are under Sales. Pipelines, Campaigns and Support are under CRM. HR & Payroll is under Team, Data Import is under Settings, and Financial Intelligence and Developer Docs are in their existing Tools groups. Signing, lead intake and unsubscribe still open from their own links.

The table tracks new work on this branch. Existing Plivex modules remain part of the PR #260 baseline.

## Where to test first

1. **Workspace and role isolation.** Verify private tasks, portal records and payslips using separate accounts.
2. **Financial changes.** Reconcile posted payroll, FX and fixed-asset entries with Books before accepting a release.
3. **Approval, retry and reversal.** Repeat a request after a network failure. Check that a second attempt cannot repeat its effects.
4. **Provider and country requirements.** Hosted sign-in, actual email and WhatsApp delivery, legal applicability of signatures, payroll rates and statutory settings remain UNVERIFIED until reviewed and tested.
5. **Phone and offline recovery.** Test a lost connection, a reload and conflicting edits from two devices.

## Open release checks

- Test hosted supplier document access and portal payments with separate verified accounts.
- Verify provider credentials and end-to-end event delivery in a sandbox. Keep unfinished adapters inactive.
- Verify workspace and account permissions with test users. Complete hosted MFA, SSO, leaked-password and backup checks with the Supabase project owner.
- Verify offline behavior on actual phones before relying on it for check-in or invoice work.

## Owner checklist before merging

Use a test workspace and sample data. Check items only once their phases are delivered and tested.

- [ ] 1. Create a task on a phone and find it in Board and List.
- [ ] 2. Assign a task to staff and check that someone else cannot read it.
- [ ] 3. Open a task from an invoice, customer, lead and ticket.
- [ ] 4. Search for a task. Check that private tasks stay hidden.
- [ ] 5. Confirm a Nova task draft and retry it. Check that one task exists.
- [ ] 6. Enable invoice follow-ups and check that only a qualifying invoice gets one task.
- [ ] 7. Submit a portal ticket and confirm the customer sees only their own tickets.
- [ ] 8. Review a late ticket, its history and the SLA alert.
- [ ] 9. Sign a sample contract on a phone. Open the signed copy and certificate.
- [ ] 10. Try an expired signature link and request country-specific legal sign-off.
- [ ] 11. Move a deal through the pipeline and reconcile its forecast amount.
- [ ] 12. Unsubscribe a sample marketing contact and verify another send is blocked.
- [ ] 13. Run draft payroll for a test employee and compare the payslip to Books.
- [ ] 14. Confirm a staff member cannot open another employee's salary record.
- [ ] 15. Dry-run an import, review duplicates and undo a test batch.
- [ ] 16. Run an automation twice and verify approval and retry history.
- [ ] 17. Open an owner alert and check the reason against the linked record.
- [ ] 18. Reconcile a group report to its entities and inspect FX and elimination entries.
- [ ] 19. Verify sign-in, session revocation and a restore in an isolated environment.
- [ ] 20. Onboard on a phone and test offline changes before making the first invoice.

## Secure links and Nova on WhatsApp

| Feature | Implemented on the feature branch | Open or UNVERIFIED |
| --- | --- | --- |
| Secure invoice links | Invoice Desk → three-dot menu → Copy secure link. Reuses the expiring, revocable invoice token and adds an actual PDF download that rechecks the link. Existing WhatsApp and SMS prefills use the token URL. | Hosted URL resolution, browser and WhatsApp behavior on physical phones are UNVERIFIED. The existing link contract is for invoices. |
| Link a staff number | Nova shows Meta consent, creates a single-use code, opens WhatsApp and asks for masked-number confirmation inside Plivex. The channel supports unlink, re-confirmation and selecting an active workspace. The server checks membership, plan and current permissions again before tools run. | Live Meta handshake, permanent-token configuration, handset experience and delivery are UNVERIFIED. Expiry or membership changes block the next request and retire the link when it is checked. |
| Nova business actions | Implemented and tested with fixtures. Personal tasks, structured lead, CRM note and expense messages use confirmation buttons. Edits invalidate the old confirmation. The server rechecks role and workspace, and verifies the saved record. Sensitive details stay in the app. | The WhatsApp tool list is smaller than app Nova's. Other high-impact requests remain private review drafts for the owner to handle in the matching module. CRM and accounting changes use the active Main Workspace. |
| Media | Implemented and tested with fixtures. JPEG, PNG and PDF files use bounded downloads, a confidence filter and editable private review. An authorized user can save a business card as a CRM lead or a paid screenshot as an expense after duplicate checks. A supplier bill can become an unposted purchase bill draft. A received screenshot can request approval after matching an open invoice. Users can separately save the original to the Vault while Meta still holds it. | Real extraction accuracy and live Vault storage are UNVERIFIED. The WhatsApp review screen supports same-currency bills with one catalog product. Multiple products or foreign currency go through Purchases. A receipt approval request does not record the payment. |
| Transactional sends | WhatsApp Cloud checks Meta-approved utility reminder or receipt templates, records opt-in, requires another administrator’s approval, consumes approval once and caps sends at 25 a day. Email campaign sending remains available. | Live approved templates, provider permission and delivery are UNVERIFIED. The sender currently supports utility templates without placeholders. |
| Channel limits | Pro entitlement, up to 60 inbound messages and 8 media items daily per workspace, with a daily OCR reservation cap of 65,536 tokens. The Nova dialog shows usage. The global flag defaults to paused. | Provider billing, throughput and recovery from an uncertain Graph response are UNVERIFIED. |

The complete code-to-configuration name comparison is in [Secret name inventory](docs/whatsapp-secret-inventory.md). No hosted secret was confirmed missing. Both reported WABA aliases work in code. Cashfree reads `CASHFREE_CLIENT_ID` with its existing alias as a fallback. Enable the channel in an isolated Meta/Supabase setup with `NOVA_WHATSAPP_ENABLED=true`.

### Phone-friendly checklist before merging

- [ ] 1. Copy an invoice’s secure link from the three-dot menu. Verify that the URL uses an opaque token.
- [ ] 2. Open the link without signing in and download the PDF. Compare the number, currency and total with the source invoice.
- [ ] 3. Open expired, revoked and incorrect links. Try downloading after revoking an already open link.
- [ ] 4. Try WhatsApp, SMS, email, share and download independently from Invoice Desk.
- [ ] 5. Open Nova on WhatsApp, review consent, then connect and check the masked number before confirming.
- [ ] 6. Send a cut, partial, expired, reused and forwarded link message. Verify the guidance and hourly cap.
- [ ] 7. Try an unlinked number, a group message and a second user attempting to claim a linked number.
- [ ] 8. Downgrade or remove the linked staff member. Try an expired or lapsed connection and re-confirm it.
- [ ] 9. Switch to another active workspace, then attempt to access a workspace where the user has no membership.
- [ ] 10. Ask for personal tasks. Try Haan, Badlo and Cancel with task, lead, CRM note and expense drafts.
- [ ] 11. Try an off-topic question, a quoted instruction, a sensitive-data request and a high-impact action.
- [ ] 12. Send a JPEG, PNG, PDF, oversized file and mislabeled file. Verify file handling and confidence.
- [ ] 13. Test 20 consented payment screenshots and 10 real bills. Include duplicate UTRs, different crops and text that tries to give Nova instructions.
- [ ] 14. Correct and review a business card, expense, supplier bill and receipt. Verify that the bill stays a draft and the receipt goes to Approvals before payment entry. Save one original to the Vault.
- [ ] 15. Request a transactional send, approve it using another account, try to send it twice and check the daily limits, audit log and kill switch.

## Combined PR 411 release review

The current workstream matrix, WhatsApp test results, owner-only tests, and staged production checklist are in [PR 411 release review](docs/PR-411-RELEASE-REVIEW.md). The combined PR contains PR 260. Full release approval remains blocked by incomplete PR 260 financial and automation items and unverified hosted acceptance. No live changes were made.

## Single release follow-up

The [single release review](docs/PR-411-SINGLE-RELEASE.md) covers the added PR 260 tax and finance workflows, accountant checklist and the full release sequence. The [52-workstream and issue matrix](docs/PR-411-RELEASE-REVIEW.md) retains the individual status and evidence. Hosted statutory formats, migration inventory and real WhatsApp acceptance remain UNVERIFIED.
