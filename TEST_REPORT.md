# Business OS test report

## Phase 1 — Projects and tasks

### What was built

Create projects and assign tasks inside the Main Workspace. Use Board or List, add comments, watch a task, see overdue work on Home, and search the tasks your account can see. Invoice, customer, and lead details include their own task panel. The invoice follow-up rule starts off and creates one task when an enabled workspace has an invoice unpaid for at least three days past its due date. Nova can show your open or overdue tasks, or prepare a new one for you to confirm.

### Tables and code

- New tables are `workspace_projects`, `workspace_tasks`, `workspace_task_comments` and `workspace_task_watchers`.
- Two additive settings control whether the module is available and whether invoice follow-ups run.
- The Tasks pages use the existing workspace identity, Team permissions and shared audit log. The main files are `src/components/workspace/tasks/`, `src/components/workspace/WorkspaceSearch.jsx` and the migration `supabase/migrations/20261206093328_business_os_projects_tasks.sql`.
- Nova uses its existing chat and confirmation endpoints and the task allowlist. Task commands and task reads use the signed-in user's database permissions.

### Checks

| Check | Result |
| --- | --- |
| Global regression and task unit tests | 968 passed on the first Phase 1 code commit |
| Nova regression | 290 passed |
| Membership, workspace, invoice helpers, architecture and action validation | 13, 3, 7, 7 and 3 passed, respectively |
| Lint, type check, architecture checks, repository hygiene and application build | Passed |
| Disposable PostgreSQL replay and SQL tests | Passed on the first Phase 1 code commit locally and in GitHub Actions. Verified cross-role boundaries, denial across workspaces, direct-delete denial, task retries and invoice follow-up auditing. |
| Chromium browser suite | 49 passed on the first Phase 1 code commit. Two focused tests passed on follow-up commit `531bc9a6`, covering phone task creation, search and the inline customer task panel. |
| Hosted Supabase, real Gemini requests and production | UNVERIFIED |

The first Phase 1 code commit is `f7fdbe5f`. Its [database CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47634616989) and [browser CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47634616977) are separate from production. Desktop/mobile work uses synthetic accounts and the build's fixture API.

### Open details

- Phase 2 added the ticket task panel and verified the ticket link in the database test.
- Branch-restricted staff need a workspace-wide grant for Phase 1 tasks. Branch-specific task access remains UNVERIFIED.
- Country-only workspaces use a default time zone for each supported country. Multi-zone workspaces need to check their desired cut-off for overdue tasks.
- Task deletion is unavailable. There is no deletion shortcut around approvals.

### Owner checklist

- [ ] Create a task on your phone, switch between Board and List, and move it to Done.
- [ ] Open an invoice, customer or lead and create a linked task from its Tasks panel.
- [ ] Assign a task to a staff member, then check it from that person's test account.
- [ ] Search for a task that account can see and confirm it cannot find someone else's private task.
- [ ] Ask Nova to draft one task, confirm it, and look for one saved task.
- [ ] Try the opt-in invoice follow-up in a test workspace with synthetic overdue invoices.

## Phase 2 — Helpdesk

Staff can open a ticket, assign it, add tags, save a reply template, write an internal note, or reply to a verified portal customer. The customer view shows the conversation. Home shows open and overdue tickets. Staff can search tickets and open linked tasks. Nova can draft a reply, summarize the conversation or suggest priority. Staff choose what to send.

The migration adds four tables for tickets, messages, tags and canned replies. The changes use Team permissions and the workspace audit log. Main files include WorkspaceSupport.jsx, CustomerSupportPortal.jsx, WorkspaceSearch.jsx, CustomerPortalPage.jsx, the assistant tool registry and the helpdesk migration. The ticket integration test also exercises the Phase 1 task link.

| Check | Result |
| --- | --- |
| Disposable SQL migration replay | Passed. An admin in a separate Singapore workspace could manage their own support module and could neither read nor resolve the UK business's ticket. |
| Portal isolation and retry | Passed. The second customer could not open the first customer's ticket. The first customer saw the public reply and could not see the internal note. Retrying creation returned the same ticket. |
| Staff operations | Database checks passed for urgent SLA recalculation, tags, replies, customer history and linked task creation. |
| Branch CI for the first helpdesk revision | [Database checks](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47635555586) and [application checks](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47635555569) passed. |
| First full browser run | 47 passed, 2 failed. The customer portal route returned 404, and the staff test could not operate its status selector. Both issues were fixed in commit 34e20dff. |
| Full browser rerun | All 49 passed, including all seven countries. The phone staff workflow resolved a late ticket, and the customer submitted and replied to a portal ticket. |
| Full local regression | Global 970, assistant 290, membership 13, workspace 3, invoice 7, architecture 7 and Nova validation 3 passed. Lint, typecheck, build, repository hygiene and navigation checks passed. |

Email and WhatsApp intake are **PENDING CREDENTIALS**. Live provider delivery and hosted authentication are **UNVERIFIED**. SLA deadlines use calendar hours by priority. The portal requires a verified customer mapping.

### Owner checklist

- [ ] From a phone, submit a ticket as a test customer and add a second message.
- [ ] Sign in as staff, add an internal note and send a public reply. Check what the customer sees.
- [ ] Change the priority, inspect the deadline and resolve the ticket. Check the overdue count.
- [ ] Open the same ticket from another customer account and another business account. Both should be denied.

## Phase 3 — Contracts and signatures

Staff can save a template, create a contract, keep earlier versions, and request a signature from a contract, invoice or quotation. The approval queue shows the signer and revision. After a different approver accepts, the requester can copy the expiring link. The signer reviews that version on a phone and types or draws their signature. Plivex saves the PDF and its certificate in Document Vault under a legal hold. Home links to renewals and expiring requests. Workspace search and Nova use the caller's access.

The migration adds contracts, contract versions, contract templates and signature requests. The main changes are in WorkspaceContracts, PublicContractSignature, workspace-platform, the approval queue, Document Vault and the Nova registry.

| Check | Result |
| --- | --- |
| Disposable database replay | Passed. Tested immutable earlier versions, duplicate requests, cross-workspace denial, self-approval denial, approval by another admin, repeated link retrieval, expiry and exactly one archived document. |
| Local regression | 972 global, 290 assistant, 13 membership, 3 workspace, 7 invoice, 7 architecture and 3 Nova validation tests passed. Typecheck, lint, repository hygiene and navigation checks passed. |
| PDF recovery test | Passed. The real PDF generator ran against a simulated private bucket. The first download failed. Two retries produced one verified PDF and one archive entry. |
| Browser suite | 51 passed on the initial contract revision. Covered type and draw on a phone, staff drafting and requesting approval, and all seven onboarding countries. |
| Branch checks | Database replay and Edge checks passed on the [first contract revision](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47643913912). |

**Known gaps.** The approved link is shared manually. The default signing policy requires a different admin. Signer identity is based on access to the secret link and the requested name. IP evidence is hashed. Legal validity in all seven countries, real hosted storage and delivery are **UNVERIFIED**. Drafts can use other scripts. Signature requests currently require text supported by the built-in PDF font. The PDF retry test used English sample documents.

### Owner checklist

- [ ] Save a contract, edit its terms, and compare both versions.
- [ ] Ask another admin to approve the old version. Check the signer and version before sharing.
- [ ] Sign once on a phone. Open the PDF in Document Vault and compare it with the approved terms and signature.
- [ ] Check the renewal alert and try an expired link. Ask local counsel which documents can use this workflow.

## Phase 4 — Deep CRM

Staff can configure sales pipelines and scoring, set deal owners or rotate assignments, track the expected close date and lost reason, and review forecasts by currency and salesperson. The public form submits leads through the workspace-platform Edge Function.

The sales pipelines migration adds workspace_sales_pipelines, workspace_sales_deals and workspace_sales_intake. Main files include WorkspacePipelines.jsx, PublicLeadForm.jsx, WorkspaceCRMPanel.jsx, workspace-platform/index.ts and assistant-pipeline-tools.mjs.

- All 52 browser tests passed on the public intake fix, including the Singapore sales pipeline and the public form retry. The application regression run recorded 973 global and 290 assistant tests passing.
- A database test had retained the previous user's identity while switching to the service account. Commit 58c21f43 corrected the test identity. The local disposable migration replay then passed for tasks, support, contracts and CRM, including assignment retries, weighted forecast totals and cross-workspace denial.
- Hosted lead capture on an external website remains UNVERIFIED. The [final GitHub run](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/48739932163) passed both the database replay and the application checks.

### Owner checklist

- [ ] Assign two sample deals in rotation and check that different salespeople receive them.
- [ ] Set a 200 INR deal to 50% and check that its weighted forecast is 100 INR.
- [ ] Close a deal as lost and confirm its reason appears and its value leaves the open forecast.
- [ ] Submit a sample enquiry from the embedded form and check that a retry creates only one lead.

## Phase 5 — Marketing

Under Customers, staff can record consent, segment an audience by company, preview a message, schedule a campaign and request independent approval. Approval covers the exact message and recipient list. Dispatch checks consent again, limits the send rate and records a provider receipt. Customers can unsubscribe through a private link. A sent message can be linked to a matching issued invoice, and results keep currencies separate.

The migration adds workspace marketing audiences, templates, consents, campaigns, messages and events. Main files are WorkspaceCampaigns, MarketingUnsubscribe, the workspace-platform marketing handler and Nova's marketing tools. The scheduler uses environment-specific Vault settings. The initial cap is 100 messages per workspace per day and 10 per minute.

- The disposable database test covered a customer without consent, independent approval, cross-workspace denial, duplicate queue attempts, receipts and unsubscribe. The local regression run passed 975 global, 290 assistant, 13 membership, 3 workspace, 7 invoice, 7 architecture and 3 Nova validation tests.
- All 53 browser tests passed, including unsubscribe recovery. Lint, typecheck, build, repository checks and the Edge handler type checks passed.
- Live mail and WhatsApp delivery, provider-approved WhatsApp templates and country-specific legal review are **UNVERIFIED**. Sending requires verified sender configuration for the workspace and channel. An ambiguous provider receipt needs reconciliation before another attempt.
- The scheduler uses the original campaign creator's current permissions. Forecast and revenue reports use the existing invoice access rules.

### Owner checklist

- [ ] Preview an audience containing one opted-in customer and one customer without consent. Only the first should count.
- [ ] Review the exact message, recipient count and schedule as a separate approver.
- [ ] Unsubscribe a sample recipient and check that pending messages are suppressed.
- [ ] Link a sample issued invoice to a matching sent message and check the amount and currency.

## Phase 6 — HR and payroll

Team members can check in and out, request leave and read their published payslips. HR can maintain employment records and review payroll. An accountant verifies dated India rule inputs. A separate admin approves a run before it posts to Books. The database locks finalized runs, payslips and adjustments.

The HR migration adds employees, contracts, attendance, leave types and requests, holidays, salary structures, statutory rule inputs, payroll runs, adjustments and payslips. App entry points are Team and Home. Nova's HR tools read the caller's own leave and published payslips.

All 53 browser tests, 976 global tests and 290 assistant tests passed. Membership, workspace, invoice, architecture, lint, type and build checks passed. The disposable SQL tests covered separate approval, missing rules, posting, retry, immutability and employee, accountant and cross-workspace salary access. [GitHub database and application checks](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/48742173126)

Real payroll rates, employee-specific TDS assessments and hosted posting are UNVERIFIED. Payroll calculation supports full India months and rejects partial employment periods and mid-month salary changes. Countries outside India can use the HR records and have payroll calculation inactive.

### Owner checklist

- [ ] Check in and out on a phone, then request leave.
- [ ] Check that an employee can see only their own published payslip.
- [ ] Have an accountant verify the sample payroll inputs and another admin approve the run.
- [ ] Compare the finalized payslips with the entry in Books and retry the same finalization.

## Phase 7 — Data import

Settings links to a guided import for customers and products. The wizard maps CSV, TSV and first-sheet XLSX columns, previews rows and checks duplicates on the server before inserting. The batch history records imports and supports independently approved rollback of unchanged, unreferenced records. Nova can read recent import status.

The migration adds workspace_import_batches with Team permissions, country scope and audit events. Main changes are WorkspaceImport.jsx, file.mjs and the Nova registry.

The disposable database replay passed for dry run, duplicate detection, repeated apply, independent rollback and cross-workspace isolation. The mapping unit test and 977 global tests passed. Lint, typecheck and build passed. All 53 browser tests passed. The UAE import flow passed after fixing a file-input readiness race. [GitHub database and application checks](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/48933642194)

Salesforce, Zoho and Tally support uses mapped exports. Native provider connections and compatibility with real customer exports are UNVERIFIED. The wizard inserts new records and stops on duplicates. An overwrite workflow remains pending.

### Owner checklist

- [ ] Dry-run a CSV or Excel file and confirm no records appear before import.
- [ ] Import the batch, retry it and confirm there is only one set of records.
- [ ] Ask another admin to approve rollback and check that an edited or referenced record blocks it.

## Phase 8 — Automation builder

The existing trigger, condition, dry run, task action and run history now accept Business OS events from tasks, tickets, signed contracts, deals, campaigns, payroll and imports. Rules create review tasks. The outbox deduplicates audit events and the worker retries through the existing queue. Only named source actions produce events, so the worker does not trigger itself. New business rules have a limit of 25 active rules and 100 pending or recently received events per workspace.

The automation-hooks migration, WorkspaceStage3Center and workspace-stage3 connect to the existing outbox and rule tables. Home shows retry counts. Search and Nova summaries check workspace permission before retrieving automation results.

The database replay verified that one payroll event produces one task even when the worker is invoked twice. The same test checks that the queue excludes sensitive audit fields. All 53 browser tests passed, including the US rule preview. Global and assistant regressions passed. [GitHub database and application checks](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/48934019466)

New triggers create review tasks. Automatic high-impact action execution and migration of the original invoice overdue task scheduler to the shared queue remain pending. Hosted worker and scheduling are UNVERIFIED.

### Owner checklist

- [ ] Preview a contract-signed rule and check that no task appears until the event actually occurs.
- [ ] Trigger an event in a test workspace and inspect the task and run history.
- [ ] Replay an eligible failed event and check the original action is not duplicated.

## Phase 9 — Nova upgrade

Nova previews a four-step business review and reads workspace-scoped task, support, renewal and import counts when requested. English and Hinglish commands are available. Existing write confirmations still route through the existing validation and permission checks. Workspace admins can set a daily model budget using estimated tokens. Budget denial stops model fallback. WhatsApp reads an unlinked personal task count only for a confirmed number with current workspace membership and task access.

The Nova migration adds daily model usage, budget settings and the verified sender lookup. NovaBudget.jsx, assistant-business-review.mjs, assistant-chat, the model router and workspace-whatsapp-webhook connect the app and channel.

Local SQL replay passed for budget caps, exact thresholds, verified sender, replay and cross-workspace denial. Both new review tests passed. The assistant suite passed 291 tests, including provider fallback denial. The global suite passed 979 tests. Deno checks passed for both assistant-chat entry points and the WhatsApp handler. All 53 browser tests passed, including Canada saving a budget. GitHub initially failed because its disposable Auth table lacked phone verification columns. The test bootstrap now supplies them.

The business review uses a fixed read-only plan. General multi-step execution beyond existing Nova confirmation flows remains pending. The budget is an estimate and uses midnight UTC. Hosted model requests and WhatsApp delivery are UNVERIFIED. WhatsApp requires the existing signed webhook credentials and a sender workspace configured in NOVA_WHATSAPP_WORKSPACE.

### Owner checklist

- [ ] Type “Business review dikhao” and review the steps. Type “Business review chalao” and compare the counts to the app.
- [ ] Save a small model budget in a test workspace and check that a blocked model request cannot run through another provider.
- [ ] Try the WhatsApp command from a verified number in a test workspace, then from a second number. Only the verified member should receive a task count.

## Phase 10 — Owner Brief and Smart Alerts

Home now has a dated Owner Brief for workspace-wide decision makers. It summarizes cash from Books, overdue receivables, overdue tasks, late tickets, low stock, the weighted sales pipeline and pending payroll. It shows why a duplicate expense or missing invoice due date was flagged and links to the record. The existing unusual-expense feed stays available on Home.

The new owner brief RPC reads existing ledgers and module records. It applies Team permissions and returns unavailable categories without substituting a zero. OwnerBrief.jsx displays the result. Invoice History and Expenses accept scoped record links.

The disposable SQL replay passed and denied cross-workspace access. The global suite passed 979 tests. All 53 browser tests passed, including navigating from the Owner Brief to tasks. Build, lint and type checks passed.

Daily email and WhatsApp brief delivery remain pending. Unusual-expense thresholds use the existing analytics rules. Hosted data and alerts are UNVERIFIED.

### Owner checklist

- [ ] Compare the Home cash balance and overdue amount with the Books reports for the same date.
- [ ] Open a sample duplicate expense or missing-date invoice from its alert.
- [ ] Compare ticket, task and payroll counts to their work screens.

## Phase 11 — Financial Intelligence

The Financial Intelligence page links to the existing cash forecast and business health tools. It adds monthly budgets versus posted ledger actuals, independently reviewed expense claims, and fixed asset depreciation drafts. Gross margin groups reconciled invoices by product or customer and shows the source journal IDs and coverage. Amounts stay grouped by currency. Entries with missing FX data flag partial budget actuals.

The finance migration adds scoped budgets, fixed assets and claims. The SQL fixtures verified draft exclusion, posted actuals, variance, source journal IDs, depreciation retries, independent claim decisions and cross-workspace denial. The reconciled product and customer fixture returned the expected gross margin with two journal sources. The local global regression run passed 980 tests and the assistant run passed 291.

The margin view covers posted eligible invoices before returns and operating costs. Fixed asset drafts use straight-line depreciation. Expense claim approval records a decision and leaves reimbursement to existing Books workflows. Hosted finance is UNVERIFIED.

### Owner checklist

- [ ] Compare a monthly budget and its variance with sample posted journal entries in Books.
- [ ] Verify a reconciled product and customer margin against invoice and COGS journals.
- [ ] Ask another team member to approve a sample expense claim.
- [ ] Generate the same monthly depreciation draft twice and check that Books shows one entry.


## Approved Workspace pages

- Kept the existing page layouts and forms. Added the approved shared navigation, blue buttons, soft cards and public link styling. Added the missing Developer Docs route and entry points within the existing sections.
- Changed the route and shell files, Sales, CRM, Team, Settings and Tools links, and Business OS page styles. The Workspaces maintain the existing record checks and currency settings.
- Owner check. Open Tasks from Home, Contracts from Sales, Pipelines/Campaigns/Support from CRM, HR & Payroll from Team, Data Import from Settings, and Finance/Developer Docs from Tools on a phone.

## Phase 12 — Portals

- Updated verified customer grants so each client record lists its own documents. Quotation acceptance uses the exact record on the grant. Added paid amounts and status for linked contract requests, and added approved supplier purchase-order and goods-receipt views.
- Changed the party-portal migration, customer and supplier screens and SQL tests. No new tables. Tests cover an identity with two customer grants, an unrelated quotation, revoked grants, a changed email, unverified suppliers, and supplier draft separation.
- Open. The supplier view displays the 100 most recent shared orders. Customer payment collection, private supplier documents and access on a hosted test project are UNVERIFIED.
- Owner check. Sign in as two customers and two suppliers. Each should see only records shared for their own account.

## Phase 13 — Integrations

- Added the Developer Docs and provider setup pages under Connected apps. Reused scoped API keys, rotation by replacement and revocation, signed webhook subscriptions, and the webhook worker retry history.
- Changed route, tools directory and browser fixture. No new tables. IndiaMART, TradeIndia, and Meta Lead Ads still need live adapters. Provider credentials and hosted delivery remain UNVERIFIED.
- Owner check. Read an invoice with a restricted test key, verify the replacement key, then revoke the old one. Send a signed test webhook from a sandbox account.

## Phase 14 — Multi-entity consolidation

- Added an entry point to existing entity and branch balances, same-transaction eliminations, management FX translation and supplier FX reconciliation within Financial Intelligence.
- Changed the route, Finance links and browser fixture. No new tables. The SQL regression tests cover cross-branch scope, eliminations and missing FX rates. Posting intercompany transactions from this screen is open. Hosted statutory consolidation is UNVERIFIED.
- Owner check. Compare two entities and the group balances for a known month, then review the exact journals in each elimination.

## Phase 15 — Enterprise security

- Added a workspace audit viewer and SQL access checks using the existing Team audit permission and workspace scope. Added optional authenticator registration, sign-out of other sessions and opt-in company sign-in. Added explicit deny policies to existing server-only tables identified in the migration replay.
- Changed audit migration, account security UI, login, environment example, SQL tests and database CI test list. No new tables. Restored the disposable database in a separate runtime and verified marker data and audit permissions.
- Open. Hosted SSO configuration, mandatory MFA enforcement, leaked-password protection, and the production backup schedule and restore remain UNVERIFIED.
- Owner check. Verify the authenticator and other-device sign-out in a test account. Ask a staff account to open the audit viewer.

## Phase 16 — Mobile and industry templates

- Added the install start URL and a network-only Service Worker that can serve a generic offline notice. A disconnected task save leaves the draft in the open form so the user can reconnect and retry through the existing idempotent task write. Existing industry choices still use the main onboarding wizard.
- Changed the manifest, worker, offline screen, Tasks form and browser tests. No new tables or stored offline workspace data. Offline attendance queues, persistent task sync, automatic industry accounting/product/automation seeding, and physical phone install remain UNVERIFIED.
- Owner check. Try installing on a phone, open the app without a connection, reconnect and start an invoice from a sample industry workspace.

## Combined verification for the approved pages and Phases 12–16

- Unified Vite build, ESLint, TypeScript, repository hygiene, migration version checks and architecture checks passed.
- 980 global unit and contract checks, 291 Nova checks, 13 membership checks, 3 workspace checks, 7 invoice utility checks, 7 architecture checks and 10 API/webhook checks passed.
- All 54 Playwright checks passed with synthetic accounts and mocked providers. The run included all seven countries, portal tickets and supplier orders, developer docs, entity reports, audit viewer, shared mobile navigation and offline recovery.
- The isolated SQL replay included the Business OS phases, customer and supplier access, entity/FX cases, audit isolation and a restore of the test database. The resulting public and global schemas had no RLS-enabled table without a policy, and the 344 security-definer routines in those schemas all had an explicit search path and denied anonymous execution.
- Hosted Supabase settings, provider delivery and device-specific install behavior remain UNVERIFIED.

## Phase 12 follow-up — Private supplier documents

- Approved suppliers can receive selected file versions from the private Document Vault. Staff open the vault from the existing supplier record and choose which file to share. The Tools route uses the destination category immediately when the user follows that link. Uploading a file or adding a new version never grants portal access automatically.
- One additive migration adds an explicit recipient reference to the existing document table. The existing Edge Function validates the signed-in supplier and requests a one-minute private download link. Share, revoke and download authorization are written to the workspace audit log. No new tables.
- The isolated SQL suite passed for Main Workspace and linked supplier records, unshared documents, repeated shares, other workspaces, approval revocation, quarantine and removal of file access. Hosted storage and customer payment collection remain UNVERIFIED.
- Owner check. Share one version from a test supplier, sign in with that supplier and save the file. Sign in with a second supplier to verify it is hidden. Remove access and verify the first supplier cannot generate a fresh link. A URL that was already issued can remain usable until its one-minute expiry.

## Phase 13 follow-up — API key rotation

- Connected apps → Public API & MCP includes Rotate. The server creates one active replacement with the original scopes and the old key expires within 24 hours. The replacement secret is displayed once. The server stores its hash and records rotation in the workspace audit log in the same transaction.
- One additive migration extends the existing key table. SQL tests passed for workspace isolation, restricted roles, preserved scopes, the transition period, and repeated requests. Both updated Edge Functions type-checked and ten API/webhook contract tests passed. Hosted provider adapters and delivery remain UNVERIFIED.
- Owner check. Rotate a test key, verify a read with its replacement, switch the test integration and revoke the previous key.

Follow-up regression run passed all 54 Playwright checks, including staff sharing a file from a supplier record, the supplier obtaining a download link, and an owner rotating an API key. It also passed all 980 global checks, the focused navigation tests, lint, type checking, version checks, and the isolated database replay and restore. Browser tests use fixture accounts and providers.

## Secure links, Nova on WhatsApp and media understanding

The complete secret-name comparison and environment inventory are in [Secret name inventory](docs/whatsapp-secret-inventory.md). Hosted settings and credentials are UNVERIFIED. No production environment was used.

| Test group | Result and evidence |
| --- | --- |
| Valid and invalid secure links | Passed browser fixtures for the public page, an actual PDF download, and expired, wrong and revoked access, including revocation before download. |
| Cut, partial, wrong, expired, reused and forwarded codes | Passed parser and isolated database fixtures. Forwarded and quoted messages cannot supply a code. Real handset forwarding indicators are UNVERIFIED. |
| Unknown sender, confirmation and duplicate webhook | Isolated SQL passed for the fixed unknown state, app confirmation, account collision and replay of the same provider event. Browser fixtures exercised consent and masked-number confirmation. |
| Role downgrade, removed member, plan lapse and workspace isolation | Isolated SQL passed for role changes, inactive membership, lost entitlement, active workspace switch and denied access to another workspace or document. |
| Off-topic, unsafe content and file validation | Unit fixtures checked wrong-type and size boundaries and that extracted instruction fields are discarded. A real injected image or PDF sent through Meta/Gemini is UNVERIFIED. |
| Duplicate evidence and approved utility sends | Isolated SQL passed for repeated evidence, one-time Vault registration, independent send approval, a changed recipient and consumption replay. Live provider approval metadata and actual delivery are UNVERIFIED. |
| Automated regressions | 55 browser checks, 980 global checks and 291 Nova checks passed. The isolated migration replay, invoice-share database tests and restore passed. The changed Edge Functions type-checked. |

### Real-media accuracy

| Sample | Requested | Evaluated through Meta and Gemini | Field accuracy |
| --- | ---: | ---: | --- |
| PhonePe/GPay payment screenshots | 20 | 0 | UNVERIFIED |
| Real supplier bills | 10 | 0 | UNVERIFIED |

No consented real samples were supplied for accuracy scoring. Synthetic parsing and storage fixtures establish behavior for their inputs. The phone-friendly checklist of 15 checks is in [Final report](FINAL_REPORT.md).

### Remaining risk

- A signed Meta request and Gemini extraction still need an isolated hosted smoke test with the owner’s configured provider accounts. The live media URL and raw private-object upload are UNVERIFIED.
- The WhatsApp media preview displays the document category and confidence. Extracted details stay in the app. The image or PDF cannot supply a command.
- Duplicate checks compare uploaded evidence and existing expenses or invoice payments. There can still be legitimate matches with identical amounts and dates. The reviewer can investigate in the app. The WhatsApp tool list covers the specific flows in the matrix. Other high-impact requests remain review drafts.
- A provider timeout after a send is claimed can require manual reconciliation. The same approval cannot send a second time.


### WhatsApp confirmation and accounting follow-up

Added a forward migration for typed draft actions. It extends the existing private drafts table and adds a service-only command with a fixed search path. No new tables, production database changes or pricing changes were needed. The Nova dialogue now offers in-app confirmation of corrected drafts. The webhook creates structured previews and keeps sensitive fields in Plivex. GitHub Actions includes the WhatsApp parser checks and applies the later Business OS migrations before database integration tests.

| Check | Result |
| --- | --- |
| WhatsApp parser and shared tool registry | 16 passing fixtures across both files. Includes typed lead, CRM note, expense and business-card data checks. |
| CRM and staff permissions | Isolated DB passed. No lead before consent. Duplicate confirmation, another actor and role downgrade blocked. An old button could not save an edited note. A business card became one reviewed lead. |
| Expenses and receipt approval | Isolated DB passed. Reviewed screenshot created and verified one expense and one ledger source. Matching already-recorded expense blocked. Received payment required a matching invoice and created one pending approval with no invoice payment. |
| Supplier bill | Isolated DB passed. Required confirmed totals and a matching product. Saved one same-currency draft with no purchase journal. Multi-product and foreign-currency bills use Purchases. |
| Security and regression | Isolated migration replay and restore passed. Changed Deno entrypoints type-checked. Global regression passed with 980 checks and membership with 13. The unified build passed. |
| Hosted providers | UNVERIFIED. The real-media accuracy table above remains pending consented examples and an isolated Meta/Gemini connection. |

The branch-only database fixture covers the actual backend commands. The browser fixture covers editing and requesting receipt approval with an isolated test account. It does not exercise Meta delivery.

## PR 411 WhatsApp release follow-up

- Signed Meta-style linking requests, reject replies, rate limits, retry after a failed send, current-role checks, immutable approval snapshots, and the three restrictive RLS policies were checked using targeted HTTP and disposable database tests.
- Invoice and quotation links were checked with valid, expired, revoked and incorrect tokens; both open as read-only documents and reauthorize PDF access. The link host is `plivex.in`.
- Two mock provider tests cover the receipt and reminder path with Nova paused and prove an unapproved or repeated send is blocked. Four synthetic media files pass the simulated response contract. Real phone and Gemini OCR accuracy remain UNVERIFIED.
- The per-item verification, rollout blockers, test checklist and live approval steps are in [PR 411 release review](docs/PR-411-RELEASE-REVIEW.md).

## Single PR 411 candidate tests

- `pr411-single-release.integration.sql` covers TDS rule verification and annual thresholds, GST source-to-journal checks, scoped entity allocation and mixed-currency treatment, approval-only automation, and balanced cash/receivable FX calculations and posting.
- `gstr1-offline-workbook.test.mjs` checks government V2.2 worksheet headers, valid XLSX encoding and refusal to export incomplete or unreconciled rows.
- `nova-whatsapp.test.mjs` and `nova-whatsapp-media.test.ts` exercise typed Gemini response handling with synthetic files, payment/receipt classification, invalid dates and sensitive references. Actual Gemini/Meta and the owner sample are UNVERIFIED.
- See [single release review](docs/PR-411-SINGLE-RELEASE.md) for scope, accountant acceptance and the owner phone checklist.

## Single release preflight

- `scripts/plan-release-migrations.test.mjs` verifies that exact metadata matches, ambiguous legacy aliases, duplicates and malformed input are distinguished. The planner only reads local migration files and exported metadata.
- `supabase/tests/workspace-country-role-matrix.integration.sql` exercises Main Workspace settings RLS and canonical journal permissions across all seven countries and five roles. It verifies that classifying a user as an admin in one workspace does not let them create a journal in another.
- Live ledger content, hosted security advisor settings, phone acceptance, and statutory samples still require their separately authorized verification.
