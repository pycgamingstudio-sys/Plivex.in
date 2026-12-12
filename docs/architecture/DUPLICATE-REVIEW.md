# Exact duplicate-content review register

**Snapshot:** Main baseline `e089acd457f125adeb500e560af1d75dcd4d9028` plus this AI-readiness refactor (2026-11-30). The 28 groups below were identified by identical Git blob SHA, meaning exact byte-for-byte file contents in the reviewed branch snapshot.

**Important:** An identical hash is an investigation clue, not permission to delete or consolidate. No files in this register are deleted by this refactor.

## Asset aliases

| Exact-content group | Classification | Safe handling |
| --- | --- | --- |
| `public/.well-known/ai-catalog.json`, `public/.well-known/ard.json` | Static metadata alias | Keep both paths until consumers/crawlers are checked. |
| `public/favicon.png`, `public/icon-256.png`, `public/plivex-identity-2026.png` | Static image aliases | Keep while manifests, install prompts and external references may use each path. |
| `public/images/yashvant-sharma.webp`, `yashwant-sharma-1.webp` | Image copy | Confirm page and deployment references before moving/removing either. |

## Frontend/server tax copies

| Exact-content group | Classification | Safe handling |
| --- | --- | --- |
| `src/global/tax/global-invoice-finalization.js`, `supabase/functions/save-invoice/_shared/tax/global-invoice-finalization.js` | Runtime-isolated copy | Frontend and Deno function have separate runtime/package boundaries. Consolidate only after proving a portable shared package and testing both runtimes. |
| `src/global/tax/tax-treatment-evaluator.js`, `supabase/functions/save-invoice/_shared/tax/tax-treatment-evaluator.js` | Runtime-isolated copy | Same as above; preserve server deployment bundle independence. |
| `src/global/tax/verified-rule-evaluator.js`, `supabase/functions/save-invoice/_shared/tax/verified-rule-evaluator.js` | Runtime-isolated copy | Same as above; compare test coverage and release packaging before consolidation. |

## Nova assistant shared-module copies

These groups include canonical root `supabase/functions/_shared/` files and function-local copies. The deployed entrypoint imports root shared modules via `../_shared/`; the nested source parity snapshot must use `../../_shared/` to resolve the same root modules from its deeper directory. The parity test normalizes this one path difference before comparing source content. Do not remove a local copy until its snapshot/deployment consumer is proven unused.

| Exact-content group | Classification | Safe handling |
| --- | --- | --- |
| `supabase/functions/_shared/assistant-context-intent.mjs`, `supabase/functions/assistant-chat/_shared/assistant-context-intent.mjs` | Snapshot / legacy copy | Preserve pending source snapshot and deploy consumer audit. |
| `supabase/functions/_shared/assistant-conversation-context.mjs`, `supabase/functions/assistant-chat/_shared/assistant-conversation-context.mjs` | Snapshot / legacy copy | Same; keep canonical root owner for new imports. |
| `supabase/functions/_shared/assistant-conversation-parsers.mjs`, `supabase/functions/assistant-chat/_shared/assistant-conversation-parsers.mjs` | Deployment snapshot copy | Kept byte-identical because the assistant-chat source parity snapshot resolves its relative import from a different directory. Update both copies together until the snapshot is retired. |
| `supabase/functions/_shared/assistant-global-client-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-global-client-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-global-client-validation.mjs` | Snapshot / legacy copy | Same; active entrypoints import root shared module. |
| `supabase/functions/_shared/assistant-global-expense-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-global-expense-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-global-expense-validation.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-global-payment-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-global-payment-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-global-payment-validation.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-global-product-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-global-product-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-global-product-validation.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-goods-receipt-context.mjs`, `supabase/functions/assistant-chat/_shared/assistant-goods-receipt-context.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-goods-receipt-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-goods-receipt-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-goods-receipt-validation.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-invoice-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-invoice-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-invoice-validation.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-lead-follow-up-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-follow-up-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-follow-up-validation.mjs` | Snapshot / legacy copy | Same; file names differ but contents match. |
| `supabase/functions/_shared/assistant-purchase-order-context.mjs`, `supabase/functions/assistant-chat/_shared/assistant-purchase-order-context.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-purchase-order-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-purchase-order-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-purchase-order-validation.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-purchasing-write-intent.mjs`, `supabase/functions/assistant-chat/_shared/assistant-purchasing-write-intent.mjs` | Snapshot / legacy copy | Same. |
| `supabase/functions/_shared/assistant-staff-invite-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-staff-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-staff-validation.mjs` | Snapshot / legacy copy | Same; file names differ but contents match. |
| `supabase/functions/_shared/assistant-supplier-invite-validation.mjs`, `supabase/functions/assistant-chat/_shared/assistant-supplier-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-supplier-validation.mjs` | Snapshot / legacy copy | Same; file names differ but contents match. |
| `supabase/functions/assistant-chat/_shared/assistant-branch-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-branch-validation.mjs` | Snapshot / legacy copy | Preserve until nested entrypoint snapshots are retired. |
| `supabase/functions/assistant-chat/_shared/assistant-warehouse-validation.mjs`, `supabase/functions/assistant-confirm/_shared/assistant-warehouse-validation.mjs` | Snapshot / legacy copy | Same. |

| `supabase/functions/_shared/nova-scheduled-tasks.mjs`, `supabase/functions/nova-scheduled-runner/nova-scheduled-tasks.mjs` | Runtime/deployment bundle copy | Keep byte-identical; the Edge Function packages its helper beside the entrypoint while the frontend and Node tests import the canonical shared module. Update both in the same change and run the shared helper tests. |

## Function endpoint and migration copies

| Exact-content group | Classification | Safe handling |
| --- | --- | --- |
| `supabase/functions/dynamic-api/index.ts`, `supabase/functions/smart-function/index.ts` | Separate deployable endpoint aliases | Both are distinct function names and may have independent external callers. Keep both until invocation and external caller audits prove one can retire. |
| `supabase/migrations/20261115072000_global_workspace_country_change.sql`, `supabase/migrations/20261115131630_global_workspace_country_change_part7.sql` | Historical migration duplicate | Applied migration history is immutable. Never delete/rename/rewrite either as cleanup. |
| `supabase/migrations/202611170002_part9_manager_expense_accounting.sql`, `supabase/recovered_remote_migrations/20261117140651_ready_plivex_manager_expense_accounting.sql` | Migration / recovered remote copy | Preserve both as source history and remote recovery evidence. |

| `supabase/migrations/20261207142850_owner_controls_scheduled_diagnostics.sql`, `supabase/migrations/20261207144749_owner_controls_scheduled_diagnostics.sql`, `supabase/migrations/20261207200000_owner_controls_scheduled_diagnostics_forward.sql` | Historical / production-version / forward migration copies | The first two filenames match the two already-applied production migration versions. The final forward migration deliberately reapplies the same OIDC-only scheduled diagnostic RPC definitions after the later actor-enforcing migrations on a clean replay. Preserve all three; do not consolidate or remove any. |

## Loading artwork

| Exact-content group | Classification | Safe handling |
| --- | --- | --- |
| `Thelogo`, `public/plivex-loading-logo.png` | Original artwork / runtime asset | Preserve the owner-uploaded original; public copy serves only branded loading components. Keep byte-identical. Do not use for favicon. |

## Future policy

- New exact duplicates must be reviewed and added here before merging.
- Prefer one canonical shared module for new server logic; do not create new function-local copies.
- Keep frontend and server copies separate where their runtime or deployment bundles require it.
- Never auto-delete duplicates based on content hashes alone.
