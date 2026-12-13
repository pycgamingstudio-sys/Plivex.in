# Single release accountant and owner review

PR 411 is the only release candidate. It contains PR 260's head and the combined Business OS changes. Keep both issue records open until their acceptance is supported. No live access, merge, or activation is authorized by this document.

## What is available on the branch

| Work | Code path and test evidence | Acceptance boundary |
|---|---|---|
| TDS thresholds | `WorkspaceTdsThresholdReview` uses the authenticated India compliance API and `main_workspace_tds_threshold`. The fixture verifies a threshold warning, independent verification, a financial-year crossing, idempotency and scope isolation. | Enter the official rule, eligible deductee class, rate, dates, threshold basis and alert fraction as a draft. Another accountant or admin verifies it. The system uses posted expense lines and previously recorded reviews for the same PAN, class and year. Review the history before relying on a result. A review never transfers or files TDS. |
| GSTR-1 offline workbook | `WorkspaceGstr1Workbook`, `main_workspace_gstr1_portal_sources` and `gstr1-offline-workbook.js`. The fixture checks posted journal amounts, required fields, B2B, B2CL, B2CS, CDNR, CDNUR, HSN by supply class, and valid XLSX structure. | The branch produces the Excel input for the official tool. The official tool generates the actual submission JSON. Signed/accountant-reviewed credit and debit note line details are supplied from the source documents and checked against posted journals. Offline Tool import and portal acceptance with a real return remain **UNVERIFIED**. |
| Approval-gated automation | The existing event worker evaluates conditions, writes run logs and retries with bounded backoff. `queue_workflow_approval_review` adds invoice, campaign and export review intents through the existing approval queue, checks the rule author again and only works for supported event/action pairs. | Configure an existing matching workspace approval policy. An intent records approval for review. It cannot be reused as permission to issue an invoice, send an external message or export a file. An authorized person completes the operation in its own screen. |
| Entity allocation | `WorkspacePublicLedgerAllocation` and `main_workspace_entity_allocation` attach a journal to a legal entity, preserve allocation history and support an audited correction. The test verifies account values, missing-rate and unallocated states, and cross-workspace denial. | A posted journal belongs to one legal entity. Use separate journals for transactions involving more than one entity. The linked-ledger report stays available separately so the same transaction is not counted twice. |
| Cash and receivable FX | `WorkspaceFxAssetClose` and `main_workspace_fx_asset` record opening evidence, estimate close and settlement differences, and create balanced adjustment drafts with the canonical journal approval. The fixture tests a cash close, receivable close, approval refusal, approved posting and realized settlement. | Register each position from the original posted asset journal and a statement or invoice proving the foreign amount. The workspace needs a qualifying `journal.post` approval policy. Use the ledger screen to post an independently approved adjustment. |
| Mixed-currency management consolidation | `main_workspace_closing_rate` selects dated direct or reciprocal rates. Posted journal lines are translated before any sum. The management view exposes per-line contributions and applies an approved intercompany pair only when the opposing translated legs offset at the same close. | Review accounts and source data. Statutory translation and CTA presentation require accountant sign-off. Where the translated legs differ, review the difference with the accountant before attempting an elimination. |
| WhatsApp media | `readWhatsAppMedia` requests typed extraction fields. Validation separates completed, pending and failed payments, checks dates and money precision, and removes untrusted or private fields from drafts. Four synthetic fixtures run through a simulated Gemini response. | Real provider OCR remains **UNVERIFIED**. No raw file is stored by Plivex unless the user explicitly saves it to the Vault. |

The GSTR-1 worksheet names and row-four headers were compared with the government download `GSTR1_Excel_Workbook_Template_V2.2.xlsx` shipped in Offline Tool v3.2.4. The fixture covers regular domestic transactions. Special supplies, amendments and unverified or unposted records require review before export. [Official download and templates](https://tutorial.gst.gov.in/offlineutilities/returns/gst_offline_tool.zip) · [Official Offline Tool guide](https://tutorial.gst.gov.in/downloads/invoiceuploadofflineutility.pdf)

For note breakdowns, use the issued note ID as the JSON key. Supply the amounts in paise from the accountant's supporting document. For example, the shape is `{ "<issued-note-id>": [{ "hsn": "610910", "uqc": "PCS", "description": "Returned goods", "quantity": 1, "rate": 18, "taxableMinor": 10000, "igstMinor": 1800, "cgstMinor": 0, "sgstMinor": 0, "cessMinor": 0 }] }`. The numbers are fictional test data, not rates to copy into policy. The total and tax have to match the posted note journal.

## Synthetic extraction results

| Fixture | Simulated Gemini response contract | Local text extraction |
|---|---:|---:|
| PhonePe-style payment screenshot | Pass | 7/7 expected tokens |
| GPay-style receipt screenshot | Pass | 7/7 expected tokens |
| Supplier bill PNG | Pass | 5/6 expected tokens |
| Supplier bill PDF | Pass | 6/6 expected tokens |

The local token check used Tesseract for images and `pdftotext` for the PDF. It matched **25 of 26** expected strings and missed the heading on the supplier PNG. The model response contract passed **4 of 4** simulated responses. Both measurements use synthetic documents. Actual Gemini accuracy remains **UNVERIFIED**.

The generated workbook opened successfully in an independent XLSX reader. All **7 of 7** generated row-four headers match the official V2.2 workbook. The disposable integration fixture also verifies authenticated service-role calls, payment reminder regression, and read-only invoice and quotation access through the existing branch checks.

## Accountant checklist

1. **GSTR-1.** Check GSTIN, filing month, turnover classification and the dated B2C Large threshold. Verify place of supply, HSN/UQC, credit/debit note classification and the component tax. Match each document and the output tax totals against the journal evidence file. Import the workbook into the current government Offline Tool, correct any official validation failures, and use the tool-generated JSON for a portal preview. Check every applicable section before filing.
2. **TDS.** Verify the rule version and effective dates, tax section and eligible deductee class. Check what counts as the triggering credit or payment, whether thresholds are inclusive, and whether deduction uses the transaction, year total or excess over the annual threshold. Reconcile the prior PAN-level history to the ledger and actual withholding records. Compare the quarterly review export with the applicable official utility before filing.
3. **Cash and receivable FX.** Check the original foreign notional, functional carrying value, source and effective date. The close formula is `round(open foreign amount × dated rate) − carrying value`. A settlement compares the booked asset credit with the proportional carrying amount released. Check historical and last-carrying gains separately, ledger references, offset account, and the equal debit and credit before approving or posting.
4. **Consolidation.** Confirm entity assignments and that Main Workspace and linked ledgers have no overlap in the chosen reporting population. Check each rate source, direction and effective date. Verify `source line amount × dated rate` and the separate debit and credit totals. Confirm evidence for each intercompany pair, its elimination date and any translation difference. The management view uses closing rates throughout. Confirm the applicable legal treatment of opening balances, income, equity and currency translation adjustments before relying on statutory consolidated statements.

## Migration and release checks

These five new migration files only add schema objects, service permissions and triggers. They do not drop objects or rewrite business rows when applied. Entries and snapshots created by the workflows are new records, and the existing journal service handles later approved posting.

1. `20261213105935_india_tds_threshold_review.sql`
2. `20261213110456_gstr1_portal_sources.sql`
3. `20261213110725_automation_review_requests.sql`
4. `20261213110838_journal_entity_allocation_and_translation.sql`
5. `20261213110942_cash_receivable_fx_events.sql`

The **older combined branch inventory** contains historical constraint replacements, including `20261212050101_business_os_automation_hooks.sql` and `20261212113200_whatsapp_transactional_approval.sql`. The encrypted backup ledger matched production. The release branch resolves the one duplicate version by keeping Nova follow-up at `20261129000100` and assigning actual cash movements `20261129000101`. A read-only production check on 13 December confirmed both versions and both SQL implementations were absent. The migration SQL is unchanged. The exact migration sequence still needs dependency and live-schema compatibility checks in isolation. [Historical migration audit](architecture/audits/2026-11-30-live-supabase-security-and-migration-baseline.md)

### Offline migration reconciliation

The existing encrypted backup workflow records `version|name` metadata in `backup/migration-ledger.tsv`. After the owner approves the backup, run this from the pinned release checkout against the private extracted metadata file:

```bash
node scripts/plan-release-migrations.mjs /private/backup/migration-ledger.tsv > /private/backup/migration-review.json
```

The script reads files locally and emits a review only. It reports exact version/name matches, historical archive aliases, version/name mismatches, and sources whose version is older or newer than the captured ledger. It marks both files of a duplicate version for review, even if one filename matches the ledger record. An exact identity match does not prove identical SQL or a complete schema. Confirm ambiguous source content in the isolated restore before proposing a production migration sequence. A restored backup older than the live ledger is insufficient for selecting migrations.

For the known collision, compare `lead_activities_assistant_idempotency_uidx`, `main_workspace_schedule_lead_follow_up_idempotent` and `main_workspace_actual_cash_movements` against the restored schema and its migration records. The same version cannot represent both independent files in the Supabase ledger. If an exact source is already recorded, preserve its version. If the other source is missing, prepare a uniquely versioned forward migration only after its absence and dependencies are verified on the restored backup. If a version is absent but its schema changes are already present, review the generated SQL and the schema signatures before deciding what bookkeeping or forward change is needed. The tool never mutates history.

## Single release sequence

1. **[NEEDS MY GO] Backup.** Confirm the project is `sqzpaiibmfsvarrkwkvb`. In **Database → Backups**, record the recovery time. Make a private encrypted export of the live schema, roles and data, and a separate export of Storage objects when needed. Save the deployed Edge Function bundles and verify that a disposable restore boots and can read the owner workspace.
2. **[NEEDS MY GO] Migrate.** Compare the exact release commit with the live ledger. Sort only the missing reviewed migrations by dependency. Resolve duplicates in the approved migration process and stop on unknown drift. Keep Nova off until the final step.
3. **[NEEDS MY GO] Deploy.** Pin `workspace-platform`, `workspace-whatsapp-webhook`, `invoice-share`, `workspace-stage3`, `workspace-approvals`, `workspace-india-compliance` and any additional changed functions in the full approved release diff. `workspace-whatsapp-webhook`, `workspace-platform`, `workspace-stage3` and `invoice-share` use `verify_jwt=false` in the candidate config and enforce authentication in the handlers. The webhook validates the Meta signature. Preserve the configured/default JWT behavior for the other functions and verify the authenticated routes. Confirm old reminder and receipt behavior before merging.
4. **[NEEDS MY GO] Merge PR 411 once.** It includes PR 260. Check the hosted frontend against the deployed backend before proceeding.
5. **[NEEDS MY GO] Invite Herry only.** Use the audited entitlement statement with the verified Herry workspace ID and sole active owner UUID. The Basic phone-test invite expires after 24 hours and ends early if the subscription lapses or another member becomes active. [Statement and undo](PR-411-RELEASE-REVIEW.md#live-sequence)
6. **[NEEDS MY GO] Enable Nova.** Set `NOVA_WHATSAPP_ENABLED` to exactly lowercase `true` and run the phone checklist. Do not recreate the existing callback.

**Fast rollback.** Set `NOVA_WHATSAPP_ENABLED` to `false`. If the webhook itself fails, the fastest path that preserves receipts is restoring its saved previous workspace webhook bundle. With separate Meta approval the legacy fallback URL is `https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/whatsapp-webhook`. That fallback only acknowledges signed events, so delivery receipts stop updating until the workspace handler is restored. Republish the previous frontend and re-deploy saved function bundles as needed. Leave the additive schema in place when rolling back code. The actual live rollback duration remains **UNVERIFIED**.

## Edge Function deployment inventory

This is the directly changed entrypoint inventory compared with `origin/main`. At the authorized deploy step, also bundle the entrypoints that import changed `_shared` modules after comparing the pinned candidate with the saved live bundles. The gateway values below come from the candidate `supabase/config.toml`; preserve existing gateway defaults where no override is committed.

| Gateway `verify_jwt` | Changed Edge Functions |
|---|---|
| `false` | `invoice-share`, `workspace-platform`, `workspace-stage3`, `workspace-supplier-portal`, `workspace-whatsapp-webhook` |
| `true` | `assistant-chat`, `assistant-confirm`, `global-accounting`, `global-part4` |
| Platform default | `paddle-webhook`, `save-invoice`, `sweep-crm-followups`, `workspace-approvals`, `workspace-india-compliance`, `workspace-quotation-tax`, `workspace-records` |

## ONLY YOU CAN DO THIS

- After the approved single release, use the [eight-step phone checklist](PR-411-RELEASE-REVIEW.md#only-you-can-do-this) with Herry's invited workspace and an unlinked second number. It includes linking, cut code, confirmation, a scoped question, expense correction, photo, PDF and an unknown number.
- Privately test 20 real payment screenshots and 10 real supplier bills. Compare required fields against originals and record document-level matches, field errors and unreadable files. Keep customer identifiers and credentials out of the test report.
- Ask the accountant to perform the independent checks above with the actual statutory files and dates. Confirm the required live Supabase Auth leaked-password protection and the approved Meta utility templates from the owner accounts during the authorized rollout.

## Open risks

Historical GST records without explicit place of supply, tax components or a posted journal are blocked from the new export. Historical withholding history may be incomplete if some earlier journals or tax records have not been classified. FX settlement needs real source documentation tying the foreign amount to the posted credit. The scope of the management consolidation is its selected ledger, and an accountant must resolve any cross-ledger overlap or statutory adjustments. Real provider delivery, phone behavior and OCR accuracy remain **UNVERIFIED**.
