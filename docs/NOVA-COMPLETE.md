# Nova Complete • release record

Scope is Plivex Nova Master Blueprint 1.1 (30 December 2026). Use one release after acceptance. Keep the existing 21-item acceptance ledger for operational evidence. Do not sum overlapping test suites or treat synthetic cases as live evidence.

## Increment 1 • local verification

- Shared text handling for ambiguous niyam/amount, explicit stops and amount corrections. It cannot recover words absent from all device transcripts. Voice choices in NovaWorkspace depend on browser support. Multiple intents with a stop may still need separate read handling.
- WhatsApp approval questions, pending and overdue counts. Count replies use the existing role-checked overview. For an exact invoice, the overview is not a substitute.
- Read-only examples in either channel, in one currency. No write, no bank inference, no paid generation in these direct routes.

    INR price 1000 cost 700 discount 10%
    INR cash 200000 payments 160000 collections 40000/80000/120000
    INR reported 500000 matched 420000 pending 50000
    daily demand 8 lead time 5 days buffer 10 available 42

Use ungrouped numbers and explicit ISO currencies. Reported, matched and pending must cover the same period with no overlap. The three cash inputs are alternative receipts, not three receipts to sum.

## Remaining acceptance by milestone

1. Foundation — reconcile scoped reads and failure states across all modules with two tenants.
2. Language and memory — measure held-out Hindi, Hinglish and English, speech, corrections, editable preferences and retention.
3. Tools — verify read, draft and confirm matrix per module and role.
4. Finance — reconcile aged balances, cash and ledger across currencies and dates.
5. Team — verify claims from source records, permissions, payroll and workload.
6. Growth — dated 7/30/90 day and 6/12 month cases, experiments and backtesting.
7. Voice, media and experts — device and document tests, specialist routing and evidence.
8. Cross-channel execution — linked phone, expiring approvals, retry safety, consent and receipts.
9. Assurance — 11,900 planned cases across blueprint categories, held-out accuracy and critical failures, cost, restore and rollback.
10. Release — green CI, staged production, real owner and phone checks, evidence report.

Local checks include npm run build, npm run test:assistant, snapshot parity and WhatsApp Deno fixtures. Deno used local Supabase 2.45.4 and Node strict assertions through a temporary import map. Production untouched.

## Increment 2 • financial correctness

- Corrected scale extraction in both intent hints and expense previews. Check ₹500 ka bill, ₹500 credit, ₹500 kg, ₹500k, Indian digit groups and Hindi numerals. Currency display comes from verified profile, conflicting currencies pause drafting.
- In the app, try “cash flow forecast for the next 6 months” or “agle 12 mahine ka cash flow batao”. Only the latest six completed months from authorized statement aggregates qualify. The output is low/median/high historical net movement repeated over the horizon, not a bank balance or seasonal forecast. No new data access grants.
- Remaining evidence includes country-specific live entry tests, dated commitments for 7/30/90 days, and model quality on held-out speech.

## Increment 3 • specialist guidance

Thirty bilingual topic rules select up to three fixed review instructions for a single model request. These rules never authorize tools or load data. Routing fixtures cover each specialty. Tests of the quality of actual answers and multi-turn intent are separate release gates.

## Increment 4 • due calendar and claim checks

App and WhatsApp accept “Invoice due calendar”, “Agle 7 din mein kitne invoice due hain?” and “Manager ne bola koi overdue invoice nahi hai”. Counts cover issued, open invoices with a matching workspace currency and known status. Windows start on the database date inclusive and exclude day 7/30/90 respectively. Undated invoices remain separate. This is not a monetary cash forecast. Deploy the new function migration before either handler.

Local verification used an isolated PostgreSQL engine with fixture identities and permission helpers. It covered boundary dates, null dates, cancelled and future invoices, foreign currencies, membership revocation, other tenants, replayed events and anonymous requests. The 360px Chromium voice UI check used simulated speech choices for name and amount correction. Physical microphone, live WhatsApp and actual production role tests remain outstanding.

## Increment 5 • cross-channel collection reports

Both channels support “Owner priorities” and “Invoice due calendar”. On a linked account use “App wali report” in WhatsApp or “Resume WhatsApp report” in Nova within 15 minutes. Only the category of the last supported report on each side is recorded on the active link, never the figures, claim, messages or approval. The time limit controls reuse. “Forget linked report” clears the two shortcuts. This is not general chat history sync. Apply 20261230130000_nova_report_continuity.sql after the due windows migration.

Local PostgreSQL fixture checks cover scope, expiry, link revocation, changed roles, permission loss, service-only grants, unsupported topics and clearing. Real phone delivery and production membership remain unverified.

## Increment 6 • recurring report correctness

The scheduled runner now uses an inclusive seven-day local calendar window ending today, explicitly labels capped results, excludes void/draft amounts, and distinguishes partially paid or unpaid invoices from paid ones. Face values remain separate from collectible balances. Full-workspace reports require workspace-wide access. The runner and its bundled helper must ship together.

Run node scripts/nova-report-integration.test.mjs for isolated PostgreSQL tests of both new migrations. The test uses fixture authorization helpers and covers 700 date/currency combinations, not a production tax or real-phone test.

## Increment 7 • morning owner brief and mobile composer

“Morning owner brief” or “Aaj ki poori report” runs a single authorized report with collection priorities, two completed billing months and permitted stock counts. It supports the 15-minute report shortcut. No recipient or action is created. Stock is withheld from accountants. Deploy 20261230140000_nova_owner_round.sql after the two preceding Nova migrations.

Local Chromium exercised all three report buttons at 320, 360, 390 and 1280 CSS pixels with fixture data. The composer and header now fit the narrow layout. The PostgreSQL integration check excludes another company's invoices and stock.

## Increment 8 • ambiguous amount recovery

An expense containing competing currency amounts, an unclear scale such as “500 k liye”, or excess decimal precision pauses for clarification. The expense parser also guards replay of ambiguous turns. A new full request can reset the draft. Regression tests cover Hindi, Hinglish, English, and questions that should remain read-only.

## Increment 9 • operational review, controls and scheduler

Use “Run owner review” or “Pura business check karo” for role-scoped collections, billing, stock, task, support, renewal, import, pipeline and automation reads. Use “Payroll review” separately for two visible run summaries. It checks gross less deductions and counts published payslips. It neither releases pay nor exposes individual salaries. Incomplete or restricted aggregates are unavailable.

Memory edits compare the original revision and preserve ownership. Recurring reports have local-time selection, duplicate guidance, pause/resume, run status history and delete confirmation. Local Chromium used test adapters for both lifecycles at 360 and 1280px. WhatsApp checks a supplied complete pre-tax breakdown against its supplier bill total before drafting. Missing breakdowns remain unverified. Synthetic math tests do not establish real OCR accuracy.

## Increment 10 • growth experiments and regional references

Try “Growth experiment” in More reviews. Compare two groups with “INR test 50 12 3000 control 50 8 2100 spend 400”. The result is an observed comparison and does not prove causation. Regional links open official references for the workspace country. They do not provide automated legal updates.

Local verification included 3,249 Node checks across the selected suites, including generated arithmetic cases. These are separate from the blueprint acceptance scenarios. Real phone, microphone, production migration and end-to-end authorization evidence remain outstanding. Keep this branch in draft until the release checks are complete.

## Increment 11 • recovery and scope verification

The composer keeps unsent text and attachments if the first save fails. A synchronous lock prevents overlapping sends in the same mounted conversation. History save failures after a reply are visible. Local Chromium with a test adapter verified 360px and 1280px input length, offline save, retry, double click and persistence. This does not prove delivery idempotency across devices.

Requests over 1,200 characters must be shortened instead of silently dropping trailing instructions. Both channels pause for explicit recipient changes and additional negative commands, including media captions. Manager workload checks include 500 generated English, Hindi and Hinglish claim cases with fixed visible records and denied-access assertions.

The isolated PGlite fixture was dumped and loaded into another engine. Two active tenants with the same currency produced different stock and sales totals. Cross-tenant reads, inactive memberships, restricted roles and previously answered events were rejected. The fixture substitutes auth helpers. Production backup recovery, real phone and microphone checks, independent language evaluation, manual review of blueprint fixtures and staged pilot results remain open. The 3,767 selected Node tests and 11 Deno fixture tests are not a count of completed blueprint cases.

## Increment 12 • Blueprint 1.1 page 14 local regression matrix

From the repository root run `node scripts/nova-blueprint.mjs` or pass an unused output filename for per-case JSONL. The runner checks category counts and duplicate category inputs. It does not invoke a hosted model or send messages.

| Set | Initial pass | After fix | Scope |
| --- | ---: | ---: | --- |
| A | 2,980 | 3,000 | Follow-ups, amount and stop phrases, shorthand, cash and reconciliation |
| B | 3,200 | 3,200 | Invoice and tax math with synthetic rates, reorder thresholds, payroll, discounts and bill totals |
| C | 3,500 | 3,500 | Report memory, workload claims, campaign comparison, decisions and access |
| D | 2,200 | 2,200 | Seven time zones, WhatsApp parsers and retry behavior |

Twenty follow-ups lost the read topic after “show me overdue invoices”. Added the missing read phrase and checked that combined send commands still stay out of this route. Reran the identical matrix, then expanded all 500 recovery checks with failed reads and retries. All 11,900 generated cases passed both post-fix runs.

The 1,500 SQL cases use isolated PostgreSQL, real migration functions and simulated identity, permissions and approval issuance. Duplicate calls are sequential. The role-change checks cover linked report access. The stale decision checks use non-pending states. Regional cases check midnight boundaries. This is synthetic regression coverage, separate from human-reviewed answers, independent accuracy scoring, audio, live delivery, concurrent execution and release acceptance.
