# Live migration source supplement — 2026-11-30

This supplement extends, but does not rewrite, the historical 2026-11-14 recovery snapshot in `README.md` and `manifest.json`.

## Read-only reconciliation

- Current Supabase ledger inspected: 162 applied migration records.
- Existing repository SQL inventory: 130 primary files under `supabase/migrations/` and 41 archival files under `supabase/recovered_remote_migrations/`.
- Version/name inventory mapped 160 live records to an existing SQL artifact by version or normalized migration name. Two applied records had no matching checked-in source file.
- The exact `statements` arrays for those two records were read from `supabase_migrations.schema_migrations` and archived verbatim below.
- The archive is outside `supabase/migrations/`; Supabase CLI will not automatically execute these files.

## Newly recovered production SQL sources

| Applied version | Ledger name | Archived source |
|---|---|---|
| `20261117140651` | `ready_plivex_manager_expense_accounting` | `20261117140651_ready_plivex_manager_expense_accounting.sql` |
| `20261123072200` | `fix_supplier_profile_jsonb_address_validation` | `20261123072200_fix_supplier_profile_jsonb_address_validation.sql` |

## Verification and safety

- Both SQL bodies are copied from the live migration ledger's recorded `statements` array; they are archived as historical evidence, not applied or replayed.
- The first source defines the manager expense accounting journal-entry authorization path and grants the RPC to `service_role` only.
- The second source tightens supplier invite profile address JSON validation and grants its RPC to `service_role` only.
- No production schema, data, migration ledger, grants, policies, function, secret, or deployment was changed.
- This closes the two missing-source gaps found in the version/name inventory. It does **not** prove byte-for-byte equivalence for every existing local/remote migration pair; those still require normalized SQL-body comparison before any consolidation or replay.
- The pre-existing duplicate local version `20261129000100` remains unchanged and is not part of the live applied ledger observed during this inspection.
