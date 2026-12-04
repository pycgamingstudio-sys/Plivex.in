import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration=readFileSync(new URL("../../../supabase/migrations/20261128180000_main_workspace_accounting_sales_fk_indexes.sql",import.meta.url),"utf8");

test("Main Workspace accounting and sales foreign keys receive supporting indexes",()=>{
 for(const index of [
  "journal_entries_created_by_idx","journal_entries_posted_by_idx","journal_entry_lines_account_id_idx",
  "sales_orders_client_id_idx","sales_orders_created_by_idx","sales_order_items_stock_id_idx",
  "delivery_challans_created_by_idx","delivery_challans_order_idx",
  "delivery_challan_items_order_item_idx","delivery_challan_items_stock_id_idx"
 ]) assert.match(migration,new RegExp("create index if not exists "+index));
});

test("Index additions are non-destructive and safe to replay",()=>{
 assert.match(migration,/create index if not exists/);
 assert.doesNotMatch(migration,/drop index|drop table|delete from/i);
});

test("The migration replay manifest and source script include every forward migration addition",()=>{
 const manifest=JSON.parse(readFileSync(new URL("../../../supabase/recovered_remote_migrations/manifest.json",import.meta.url),"utf8"));
 const script=readFileSync(new URL("../../../scripts/verify-migration-replay.mjs",import.meta.url),"utf8");
 // The captured_at field remains the historical source snapshot; the local
 // migration inventory is maintained as new forward-only migrations are added.
 assert.equal(manifest.captured_at,"2026-11-14");
 assert.equal(manifest.local_migration_files,manifest.local_only_files.length+manifest.basename_matches.length);
 assert.ok(manifest.local_only_files.includes("20261128160000_main_workspace_accounting_period_close.sql"));
 assert.ok(manifest.local_only_files.includes("20261128170000_main_workspace_recurring_schedule_anchor_dates.sql"));
 assert.ok(manifest.local_only_files.includes("20261128180000_main_workspace_accounting_sales_fk_indexes.sql"));
 assert.ok(manifest.local_only_files.includes("20261130100000_part1_procurement_three_way_match.sql"));
 assert.ok(manifest.local_only_files.includes("20261130120000_part1_verified_customer_portal.sql"));
 assert.ok(manifest.local_only_files.includes("20261130130001_part1_legal_entity_transaction_context.sql"));
 assert.ok(manifest.local_only_files.includes("20261130160000_part1_customer_portal_all_workspaces.sql"));
 assert.ok(manifest.local_only_files.includes("20261130170000_part1_legal_entity_default_guard.sql"));
 assert.ok(manifest.local_only_files.includes("20261130180000_part1_lazy_default_legal_entity.sql"));
 assert.ok(manifest.local_only_files.includes("20261130190000_part1_supplier_payment_destination_approval.sql"));
 assert.ok(manifest.local_only_files.includes("20261130200000_part1_supplier_payment_destination_listing.sql"));
 assert.ok(manifest.local_only_files.includes("20261128190000_main_workspace_sales_challan_reservations.sql"));
 assert.ok(manifest.local_only_files.includes("20261129090000_main_workspace_cash_flow_statement.sql"));
 assert.ok(manifest.local_only_files.includes("20261129200000_stage2_branch_active_access_guard.sql"));
 assert.ok(manifest.local_only_files.includes("20261130260000_part3_governance_hardening.sql"));
 assert.ok(manifest.local_only_files.includes("20261130270000_part3_approval_entitlement_document_versioning.sql"));
 assert.ok(manifest.local_only_files.includes("20261130280000_part4_service_only_rls_deny_policies.sql"));
 assert.ok(manifest.local_only_files.includes("20261204145108_main_workspace_ageing_unapplied_credits.sql"));
 assert.ok(manifest.local_only_files.includes("20261204150000_main_workspace_crm_contact_match.sql"));
 assert.match(script,/candidatePlan\.length !== expectedCandidateCount/);
 assert.match(script,/new Set\(candidatePlan\.map\(\(x\) => x\.path\)\)\.size !== expectedCandidateCount/);
});
