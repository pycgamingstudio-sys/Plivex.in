# PR 411 release review

**Release decision: blocked.** PR 411 contains PR 260's current head (`e9cf168e6a19`) and the inspected `main` head (`128d49f20d66`). PR 260 has merge conflicts against `main`; merging the combined candidate once avoids a second, conflicting merge. The two related open issues are [#58, shared app and country behavior](https://github.com/pycgamingstudio-sys/Plivex.in/issues/58) and [#146, international invoices](https://github.com/pycgamingstudio-sys/Plivex.in/issues/146). No live Supabase or Meta operation or merge was performed.

## WhatsApp and document acceptance

| Item | Candidate status | Evidence and limits |
|---|---|---|
| 1. Linking and Hinglish responses | DONE in automated checks | `workspace-whatsapp-webhook/handler.test.ts` sends signed fixtures for valid, cut, wrong, expired and reused codes and checks the reply attempts and wording. `supabase/tests/nova-whatsapp.integration.sql` checks actual code expiry, one-use and confirmation. |
| 2. Current role and hourly caps | DONE in automated checks | The database suite covers role downgrade, removal, plan lapse, workspace switching, a discovery reply once per hour and five link attempts per hour. The HTTP test checks the fixed reply. |
| 3. Signed retries | DONE in automated checks | The HTTP test rejects altered signatures and forces a Graph failure, then retries the stored response without processing the event twice. Database assertions cover claiming, releasing and preventing repeat delivery after success. |
| 4. Low-impact previews and corrections | DONE in automated checks | `nova-whatsapp.test.mjs` covers all four preview types and corrections. `Badlo amount: 175.50` retains the other fields and creates a fresh preview. SQL checks draft replacement and confirmation. Sensitive number patterns are masked in replies. |
| 5. High-impact review | DONE for draft and approval | SQL tests all five draft types, verifies only the app can submit an approval, blocks self-approval, and verifies no action ran. An authorized person completes the actual action in its Plivex screen after approval. The WhatsApp approval is a review decision and does not trigger execution. |
| 6. Media and duplicate detection | PARTIAL | Four synthetic real-format files exercise the download and normalized response paths with simulated Gemini. SQL checks duplicate evidence and payments. Raw buffers are cleared and no Plivex file is saved unless the user confirms a Vault save. Actual OCR accuracy and Meta delivery are UNVERIFIED. |
| 7. Secure invoice and quotation links | DONE in automated checks | `invoice-share/handler.test.ts` checks valid, expired, revoked and wrong tokens and the production host for both. Playwright exercises both read-only PDF paths. Hosted clipboard and link resolution are UNVERIFIED. |
| 8. Daily limits and pause | DONE in automated checks | SQL exhausts 60 inbound messages, 8 media items and 65,536 reserved OCR tokens per workspace. The HTTP test verifies that pausing Nova stops its replies and signed delivery receipts still work. Approved utility sends have separate limits. |
| 9. Explicit service-only RLS | DONE in disposable database | `workspace_service_only` restrictive policies protect `public.invoice_share_links`, `public.invoice_share_rate_limits` and `public.whatsapp_delivery_logs`. The SQL suite checks all three. |
| 10. Old receipt and reminder flows | DONE for the old webhook and supported utility sends | Legacy `whatsapp-webhook` answered the challenge and acknowledged signed JSON. The previous workspace webhook handled `sent`, `delivered`, `read` and `failed`. All four statuses pass in the new HTTP test, and unknown statuses are ignored. `whatsapp-transaction.test.ts` verifies approved utility reminders with body values and fixed receipts, provider IDs, no unapproved send and no repeat claim with Nova paused. The new sender supports approved positional and named body values. Header media and dynamic URL buttons are outside this rollout; confirm that no live template depends on them. Free-form outbound messages are outside the approved scope. |

### Synthetic media accuracy

| File | Simulated response contract | Real Gemini accuracy |
|---|---|---|
| PhonePe-style payment screenshot | Passed | UNVERIFIED |
| GPay-style receipt screenshot | Passed | UNVERIFIED |
| Supplier-bill PNG | Passed | UNVERIFIED |
| Supplier-bill PDF | Passed | UNVERIFIED |

Four of four simulated responses matched the fixture expectations. This is a contract test with predetermined model responses. Real accuracy was measured on **0 of 20 screenshots** and **0 of 10 bills**. The fixtures contain no private customer data.

## Related issues

| Issue | Acceptance item | Status and evidence |
|---|---|---|
| #58 | Shared host, shell and routes; no separate Global destination | DONE in unified build and routing tests. Hosted redirects and obsolete Cloudflare bindings UNVERIFIED. |
| #58 | Identity, membership and country behavior | DONE in browser onboarding across seven countries and disposable isolation tests. |
| #58 | Preserve India sign-in, recovery, invoices and clients | Candidate regression tests passed. Hosted auth and preservation of real India data UNVERIFIED. |
| #58 | International operations, policy enforcement and formatting | Candidate tests cover settings and accounting permissions across all seven countries and five roles, with a separate workspace used to check isolation. Full hosted workflow acceptance remains UNVERIFIED. |
| #58 | Build, migrations, security and provider limits | Candidate evidence exists. Live advisor and provider checks UNVERIFIED. |
| #146 | Base currency on all plans and an entitlement for extra currencies | DONE in canonical invoice and currency-policy tests. Hosted plan activation UNVERIFIED. |
| #146 | Tax confirmation UX and collection safeguards | DONE in candidate invoice/browser and tax tests. Real statutory use UNVERIFIED. |
| #146 | Final commercial issuance distinct from drafts and tax invoices | DONE in tested canonical issuance and saved-status paths. Hosted issuance UNVERIFIED. |
| #146 | Test and release | Candidate checks apply to the combined PR. Live release is blocked. |

## Single-release follow-up

See the [accountant and owner review](PR-411-SINGLE-RELEASE.md) for the new finance workflows, validation boundaries, migration inventory, deployment sequence and statutory acceptance checklist. The table below retains each of the 52 workstreams.

## PR 260 workstream inventory

DONE means candidate test evidence exists for the recorded scope. Provider and live-system acceptance remain UNVERIFIED. The [original tracker](PART-4-MASTER-DELIVERY-TRACKER.md) and [requirement crosswalk](PART-4-REQUIREMENT-CROSSWALK.md) retain the full reference history.

| # | Workstream | Status | Evidence and limits |
|---|---|---|---|
| 1 | Feature inventory and baseline | DONE | The baseline tests verify deterministic output, route owners and gates, Edge Function entrypoints, candidate migration files and Paddle setting names. Hosted provider IDs require a provider-side inventory. |
| 2 | Competitive workflow gap matrix | DONE | The [requirement crosswalk](PART-4-REQUIREMENT-CROSSWALK.md) maps all 52 workstreams. Governance tests reject missing and duplicate entries and invalid evidence paths. |
| 3 | Main Workspace end-to-end | DONE | Chromium tests provision all seven countries with synthetic auth, open workspace settings as owner and verify all four restricted roles are redirected in every country. Disposable database tests cover tenant isolation. Hosted end-to-end acceptance remains. |
| 4 | Desktop and mobile navigation | DONE | Navigation and mobile layout regression tests passed in candidate CI; production browser smoke evidence remains. |
| 5 | Industry workflows | DONE | Retail, wholesale, services and manufacturing setup templates configure the existing industry modules during onboarding. Chromium confirms the four module selections and the unchanged general-business path. Industry pilots remain pending. |
| 6 | Document management | DONE | Disposable PostgreSQL tests cover private document roles, version lineage, retention, legal holds and archived-object retry. Malware scanning and hosted lifecycle checks remain open. |
| 7 | Sales documents | DONE | Disposable PostgreSQL follows the same quotation through acceptance, conversion, VAT invoice issuance and payment. It reconciles balanced journals and verifies repeat submissions create one invoice and payment. Production evidence remains pending. |
| 8 | CRM and lead management | DONE | Workspace contact review and lead conversion pass. The API deduplicates stable source IDs across key rotation and request-cache cleanup, rejects changed payloads and preserves user deletions. Third-party connector sandbox acceptance remains. |
| 9 | Customer and supplier records | DONE | Disposable PostgreSQL tests cover verified customer grants, workspace scoping, revocation and supplier profile submission. Customer merge and production lifecycle evidence remain. |
| 10 | Onboarding and discovery | DONE | Chromium drives the Main Workspace onboarding form for all seven countries with a synthetic authenticated provider, verifying currency review and the submitted country, locale and work profile. Live identity-provider acceptance remains pending. |
| 11 | Tax rules registry | DONE | Live inspection on 4 December 2026 found 88 verified baseline rules across seven countries. Candidate Deno tests cover effective-date cutover, default treatment, destination and draft isolation. Disposable PostgreSQL covers controlled publication, rejection of overlap and issued-invoice tax. |
| 12 | Seven-country localization | DONE | Seven-country browser tests cover country, currency and locale choices. Invoice sharing recognizes all seven national phone formats and invoice preview and historical downloads prefer the saved locale. Local-language coverage for every screen remains outside this test. |
| 13 | GST and TDS | DONE for threshold review | Effective-dated draft and verified rules, posted-journal thresholds and alerts, deduction estimates and audit. Actual withholding and Protean acceptance UNVERIFIED. |
| 14 | GSTR-1 preparation | DONE for offline workbook generation | Official V2.2 worksheet structure, ledger tie-out and regular B2B/B2C/note/HSN evidence. GST Offline Tool import and portal acceptance UNVERIFIED. |
| 15 | GSTR-2B and ITC reconciliation | DONE for review | CSV and portal JSON fixtures cover reconciliation and exception review. Live portal variants and accountant acceptance UNVERIFIED. |
| 16 | GSTR-3B and calendar | DONE | The ordinary outward-tax ITC preview and QRMP calendar have automated coverage for allocation order, both state groups, optional IFF, PMT-06, leap years and quarter rollover. GST Portal extensions and special balances still require review. |
| 17 | E-invoice and e-way bill | NOT DONE — owner deferred | E-invoice and e-way bill work remains outside the approved scope. |
| 18 | Double-entry accounting | DONE | Journal balance and immutability integration suites passed on candidate; production posting/reconciliation acceptance remains. |
| 19 | Chart of accounts and ledger | DONE | Ledger/reporting schema and accounting regression suites passed on candidate; production reconciliation remains. |
| 20 | Bank reconciliation | DONE for file imports | CSV and supported PDF reconciliation. Live feeds and provider verification remain outside the approved scope. |
| 21 | Financial statements | DONE | Disposable PostgreSQL reconciles posted journals to trial balance, general ledger, P&L, balance sheet and cash flow. It covers draft exclusion, non-cash entries and cross-workspace denial. Reconciliation with production source records remains. |
| 22 | Cash flow and ageing | DONE | Disposable PostgreSQL reconciles forecast and ageing balances, including mismatched payment snapshots, void notes, supplier credits without bills and cross-workspace access. Production source reconciliation remains. |
| 23 | Payments and allocations | DONE | Partial allocation, refund and idempotency regression suites passed on candidate; live provider lifecycle remains external. |
| 24 | Invoice and quotation tax | DONE | The Main Workspace quotation editor requests a published tax estimate, preserves the amount and rule snapshot, and uses the saved amounts in the PDF. Seven-country Edge Function fixtures cover tax components and region selection. Chromium verifies calculation, invalidation after price edits and snapshot persistence. Existing invoice tests cover calculation and issuance. Hosted acceptance remains. |
| 25 | Multi-warehouse | DONE | Warehouse and location-scope regression suites passed on candidate; production transfer reconciliation remains. |
| 26 | Batch and serial tracking | DONE | Disposable PostgreSQL verifies atomic serial receipt, retry identity after transfer, issued-invoice-only sale and a return event linked to the original sale. Batch quality and invoice allocation regressions also run in CI. Production trace evidence remains. |
| 27 | Stock transfers | DONE | Transfer/in-transit and atomicity suites passed on candidate; production workflow evidence remains. |
| 28 | PO and GRN | DONE | Procurement, receipt and three-way matching suites passed on candidate; production workflow evidence remains. |
| 29 | Supplier portal | DONE | Management rejects inactive members and membership lookup failures. Passing disposable PostgreSQL checks cover token expiry, revocation, one-time use and its audit event. External email and hosted portal smoke tests remain. |
| 30 | Sales fulfilment | DONE | Disposable PostgreSQL verifies split delivery, invoice linking and an atomic return linked to an issued credit note. It checks quantity limits, retry safety, stock movement and the balanced sales/tax credit. Historical inventory cost reversal and hosted reconciliation remain. |
| 31 | Roles and permissions | DONE | RBAC, permission and branch-scope tests passed on candidate; complete action/resource/role matrix and production audit remain. |
| 32 | Branches and entities | DONE for Main Workspace allocation | Posted journals can be assigned or corrected through a new audited revision. The source ledger remains intact. Hosted role and chart acceptance UNVERIFIED. |
| 33 | Approval workflows | DONE | Approval, stale-state, expiry and delegation suites passed on candidate; all context-based approval rules remain. |
| 34 | Delegation | DONE | Time-bound delegation and revocation foundations have passing candidate tests; full role/scope matrix remains. |
| 35 | Audit and export | DONE | Disposable PostgreSQL tests cover manager export scope, authorization after permission revocation, immutable audit and controlled retention. Hosted export download and retention evidence remain. |
| 36 | Automation engine | DONE for tested approval review actions | Contract/deal invoice review, campaign and export intents enter the existing approvals queue. The existing worker handles matching, retry and idempotency. Authorization for final execution remains with the relevant app workflow. |
| 37 | API and webhooks | DONE | API scope, idempotency, signature and replay-protection contract tests passed on candidate; provider-specific sandbox evidence remains. |
| 38 | MCP/integration access boundary | DONE | MCP JSON-RPC dispatch uses declared read methods and preserves the separate scoped REST write surface. Deno covers method validation and mixed envelope rejection. Third-party connector smoke checks remain. |
| 39 | Entitlement registry | DONE | Server-side entitlement and grace-period regression tests passed on candidate; full customer/provider reconciliation remains. |
| 40 | Free plan mapping | DONE | Disposable PostgreSQL compares the versioned Free feature map against the existing server feature catalogue. Production account reconciliation remains. |
| 41 | Basic plan mapping | DONE | Disposable PostgreSQL compares the versioned Basic feature map with the existing server catalogue and exercises lead access through the subscription lifecycle. Hosted provider and cohort reconciliation remain. |
| 42 | Pro plan mapping | DONE | Disposable PostgreSQL compares the versioned Pro feature map with the existing server catalogue and verifies an active Pro team entitlement. Hosted provider and cohort reconciliation remain. |
| 43 | Enterprise plan mapping | DONE for quote mapping | Enterprise contract quote and entitlement mapping. Hosted activation UNVERIFIED. |
| 44 | Grandfathering | DONE | Disposable SQL verifies historical plan versions, override precedence, expiry and the read-only reconciliation report's plan and price findings. Review against actual customer contracts remains. |
| 45 | Commercial engine | DONE | All seven country price and checkout-currency configurations pass Node tests. Disposable PostgreSQL exercises Paddle activation, grace, pause, resume and refund. Real Paddle and Cashfree sandbox purchases remain. |
| 46 | FX and multi-currency | DONE for reviewed asset FX events | Cash and receivable positions use posted evidence. Close and settlement adjustments are balanced and approval-gated. Accountant valuation and hosted workflow UNVERIFIED. |
| 47 | Consolidated reporting | DONE for management consolidation | Separate ledgers avoid double-counting; source journals, rates and line calculations are visible. The reviewed mixed-currency pair is applied only when its translated legs offset. Statutory presentation UNVERIFIED. |
| 48 | Security remediation | PARTIAL | Candidate RLS and function checks pass. Hosted advisors and leaked-password protection UNVERIFIED. |
| 49 | Reliability and monitoring | DONE | Disposable PostgreSQL covers webhook retries, dead-letter transitions, replay deduplication and operator queue-health reporting by configurable overdue cutoff. Hosted alert routing and on-call evidence remain. |
| 50 | Backup and restore | DONE | CI runs a disposable PostgreSQL dump and restore and compares restored policy counts and India payment-log integrity. A signed hosted restore drill remains open. |
| 51 | Release and rollback | DONE | CI executes migration rollback probes and verifies the failed changes leave no schema residue. The production rollback drill and automatic disable thresholds remain open. |
| 52 | Production acceptance | NOT DONE | Live release, restore and owner sign-off require the gates below. |

## Migration impact

The five original candidate files below run in filename order, followed by the forward migration. Review and apply the full PR 411 inventory by dependency after comparing it with the hosted ledger. The release branch keeps Nova follow-up at `20261129000100` and gives actual cash movements its own version `20261129000101`. Production metadata and schema checks confirmed both migrations were absent on 13 December. The full hosted migration sequence still requires review. [Migration audit](architecture/audits/2026-11-30-live-supabase-security-and-migration-baseline.md)

| Migration | Effect on existing structures or data |
|---|---|
| `20261212113000_nova_whatsapp_channel.sql` | Inserts new feature and plan-map records with `ON CONFLICT DO NOTHING`. Creates tables, routines and the pilot-access check. No update or delete of existing business rows. |
| `20261212113100_nova_whatsapp_actions.sql` | Adds routines. The writes inside their bodies occur only when called. |
| `20261212113200_whatsapp_transactional_approval.sql` | Drops and recreates a **constraint**, widening the permitted approval action types. Preserves all rows. PostgreSQL can take a table lock for this change. |
| `20261212113300_nova_whatsapp_vault.sql` | Adds the Vault routine. Only a later confirmed call writes a record. |
| `20261212113400_nova_whatsapp_business_confirmations.sql` | Adds nullable columns to the new WhatsApp draft table and installs the confirmation routine. No data backfill or deletion. |
| `20261213083124_nova_whatsapp_reply_delivery_and_service_policies.sql` | Adds restrictive RLS, a quotation snapshot column and a single-document check to the share table, and relaxes the invoice ID column to allow a quotation row. Adds retry columns and routines. The scheduled job clears expired retry content from new columns. Verify cron is available before enabling the live channel. |

| `20261213122500_nova_whatsapp_owner_phone_test.sql` | Extends the existing entitlement check for an explicitly invited sole Basic workspace owner. Changes no table, plan, price or customer row. |

## Live sequence

1. **[NEEDS MY GO] Backup.** Confirm live project `sqzpaiibmfsvarrkwkvb`. In Supabase open **Database → Backups** and record the latest usable recovery timestamp. Take a fresh encrypted logical export of roles, schema and data to private storage. Back up Storage objects separately if part of the restore plan. Restore a copy in an isolated project and confirm expected row counts and access. Save the currently deployed Edge Function bundles and versions as rollback artifacts. [Supabase backup instructions](https://supabase.com/docs/guides/platform/backups)
2. **[NEEDS MY GO] Migrate.** Compare the hosted migration ledger with the pinned review commit and the disposable restore. Apply only missing reviewed migrations in order with Nova paused. Verify RLS, grants, the receipt-log table and the final migration versions. Stop at any unexpected migration discrepancy.
3. **[NEEDS MY GO] Deploy functions.** Deploy `workspace-platform`, `workspace-whatsapp-webhook`, `invoice-share` and `workspace-approvals` at the tested commit. The first three use `verify_jwt=false`. The handlers authenticate workspace actions and link management themselves. Public links use opaque tokens and Meta uses its HMAC signature. Preserve `workspace-approvals`' existing gateway and in-handler controls. It is needed to display the new approval details. Verify the existing Meta callback and signed receipts with Nova paused.
4. **[NEEDS MY GO] Merge.** Merge PR 411 once after the deployed backend passes compatibility checks and the reviewed head is green. PR 260 is already included. Resolve the superseded PR separately after owner approval.
5. **[NEEDS MY GO] Invite Herry's workspace.** Verify the exact workspace and active owner IDs in read-only checks. For the Basic owner phone test, use the existing audited override below. It applies only while the owner is the workspace's sole active member, the Basic subscription is active, and the invite is within its 24-hour limit. Ordinary Pro invitations continue to use their existing eligibility rules.

   ```sql
   select public.main_workspace_set_entitlement_override(
     '<verified Herry workspace ID>', '<verified sole active workspace owner UUID>'::uuid,
     'nova.whatsapp', true, 'Nova WhatsApp owner phone test', now() + interval '24 hours'
   );
   ```

   To undo, call the same function with `false`, reason `'Owner-approved Herry pilot rollback'` and `null` expiry. It adds an audited disabling override.

6. **[NEEDS MY GO] Enable.** Set `NOVA_WHATSAPP_ENABLED` to lowercase `true` last. Run the phone checklist. The existing Meta subscription does not need to be recreated.

### One-minute rollback

Set `NOVA_WHATSAPP_ENABLED` to `false` first. Confirm Nova has stopped replying while signed delivery receipts still reach the workspace handler. If the workspace endpoint fails, redeploy its saved previous bundle. With separate Meta approval, the emergency legacy callback is `https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/whatsapp-webhook`. The legacy endpoint acknowledges signed payloads and **does not update delivery receipts**. Keep the workspace callback when only Nova needs to be paused. Redeploying the saved function versions is a follow-up operation. Keep additive database objects during the code rollback. Restoring the live database is a separately approved decision because later writes would be affected.

## ONLY YOU CAN DO THIS

Use your phone and invited workspace after the live enable step. Use test records for any action that writes data.

| # | On your phone | Expected result |
|---|---|---|
| 1 | In Nova, tap **Nova on WhatsApp**, accept consent and send the prefilled message unchanged. | A Hinglish reply asks you to confirm the masked number in Plivex. |
| 2 | Generate another code and cut off two characters before sending. | Friendly guidance asks you to generate a fresh code and send it unchanged. |
| 3 | Send a fresh valid code and return to Plivex. Confirm the masked number. | Status changes from pending to connected. |
| 4 | Send `Nova mere tasks`. | Nova replies with your active personal task count. |
| 5 | Send `Expense: 150 | Fixture Shop`. Tap **Badlo**, then send `Badlo amount: 175`. Try **Cancel** on one draft and **Haan** on a fresh fixture. | The updated preview keeps the vendor and changes the amount. Cancel makes no expense. Haan saves only if the app permits direct expense creation. |
| 6 | Send a consented payment screenshot twice. | The first shows confidence and a review draft. The second is flagged as a possible duplicate. No payment is posted by the screenshot. |
| 7 | Send a supplier PDF under 4 MB. | Nova shows a draft to review or asks you to check a low-confidence file. Complete any missing line items in Purchases. |
| 8 | Send `Nova my tasks` twice from an unlinked number within an hour. | One fixed linking reply arrives, with no workspace data. |

Privately test 20 real PhonePe/GPay screenshots and 10 real bills. Compare each applicable amount, currency, date/time, party, reference, direction, bill number and tax amount against the original. Record cases as fully matched, field mismatches, or unreadable. Use redacted or consented samples and avoid recording private identifiers or credentials in the results. The owner can also check the Meta profile display name, logo, and active approved template inventory in Meta's admin screens.

## Open risks

- A Graph timeout after Meta accepted a reply can produce a duplicate reply during retry. The inbound business command is deduplicated. Replies are kept for a bounded retry window and then cleared.
- Staging tokens cannot resolve on production merely because the returned link uses the production host. Use the matching environment when testing.
- Quotation links share the saved snapshot. Revoke and reissue when an earlier quote needs to be withdrawn.
- The real OCR sample, live Meta provider behavior, tax portal formats, mixed-currency close items and full role/country acceptance are still unverified or incomplete. The release gate remains closed.
