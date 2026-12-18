import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

const [tab, counts, serials, quality, logistics, intelligence, supplierReturns, governance, apiAccess, countSql, qualitySql, logisticsSql, procurementSql, supplierReturnSql, governanceSql, governanceTest, apiMigration, apiFunction, apiTest] = await Promise.all([
  read("../../components/dashboard/IndiaPart4Tab.jsx"),
  read("../../components/workspace/WorkspaceInventoryCounts.jsx"),
  read("../../components/workspace/WorkspaceSerialTraceability.jsx"),
  read("../../components/workspace/WorkspaceBatchQualityControls.jsx"),
  read("../../components/workspace/WorkspaceWarehouseLogistics.jsx"),
  read("../../components/workspace/WorkspaceInventoryIntelligence.jsx"),
  read("../../components/workspace/WorkspaceSupplierPurchaseReturns.jsx"),
  read("../../components/workspace/WorkspaceProcurementGovernance.jsx"),
  read("../../components/workspace/WorkspaceInventoryApiAccess.jsx"),
  read("../../../supabase/migrations/20261217150000_main_workspace_stock_count_register.sql"),
  read("../../../supabase/migrations/20261218090000_main_workspace_batch_quality_audit.sql"),
  read("../../../supabase/migrations/20261218120000_main_workspace_warehouse_logistics.sql"),
  read("../../../supabase/migrations/20261217130000_main_workspace_procurement_supplier_po_hardening.sql"),
  read("../../../supabase/migrations/20261218160000_main_workspace_supplier_purchase_returns.sql"),
  read("../../../supabase/migrations/20261218170000_main_workspace_procurement_governance.sql"),
  read("../../../supabase/tests/main-workspace-procurement-governance.integration.sql"),
  read("../../../supabase/migrations/20261218180000_main_workspace_inventory_public_api.sql"),
  read("../../../supabase/functions/inventory-api-v1/index.ts"),
  read("../../../supabase/tests/main-workspace-inventory-public-api.integration.sql"),
]);

test("all Buy & Stock capabilities remain integrated in the existing Inventory & Procurement workspace", () => {
  for (const [id, label] of [
    ["warehouses", "Stock & warehouses"], ["transfers", "Transfers"], ["counts", "Stock counts"],
    ["traceability", "Serials & batches"], ["logistics", "Warehouse logistics"],
    ["purchasing", "Purchase orders"], ["returns", "Supplier returns"], ["intelligence", "Intelligence"], ["history", "Movement history"],
  ]) assert.ok(tab.includes(`["${id}","${label}"`), `Missing integrated section: ${label}`);
  for (const component of ["WorkspaceInventoryCounts", "WorkspaceSerialTraceability", "WorkspaceBatchQualityControls", "WorkspaceWarehouseLogistics", "WorkspaceInventoryIntelligence", "WorkspaceSupplierPurchaseReturns"]) {
    assert.ok(tab.includes(component), `Missing integrated component: ${component}`);
  }
});

test("resolved Main Workspace identity is passed to dependent Buy & Stock panels", () => {
  assert.match(tab, /const workspaceUser=useMemo\(\(\)=>\(\{\.\.\.user,workspace_id:workspaceId\}\),\[user,workspaceId\]\)/);
  for (const panel of ["WorkspaceInventoryCounts", "WorkspaceBatchQualityControls", "WorkspaceInventoryIntelligence", "WorkspaceWarehouseLogistics"]) {
    assert.match(tab, new RegExp(panel + "[^\\n]*user=\\{workspaceUser\\}"));
  }
  assert.match(logistics, /const workspaceId = user\?\.workspace_id/);
  assert.doesNotMatch(logistics, /from\("profiles"\)/);
});

test("parent inventory data reads are workspace-filtered and paginated", () => {
  assert.match(tab, /\.eq\("workspace_id",workspaceId\)/);
  assert.match(tab, /\.range\(offset,offset\+999\)/);
  assert.match(tab, /offset\+=1000/);
  assert.doesNotMatch(tab, /\.limit\(500\)/);
  for (const table of ["warehouses", "stock", "purchase_orders", "purchase_order_items", "stock_movements", "stock_transfers", "inventory_batches"]) {
    assert.ok(tab.includes(`"${table}"`), `Missing shared data source: ${table}`);
  }
  assert.match(tab, /purchase\.directory/);
});

test("procurement writes require an approved workspace supplier and use idempotent RPC creation", () => {
  assert.match(tab, /india_part4_create_purchase_order/);
  assert.match(tab, /Choose an approved supplier/);
  assert.match(procurementSql, /has_ws_role\(v_workspace,ARRAY\['admin'::app_role,'manager'::app_role\]\)/);
  assert.match(procurementSql, /v_supplier\.status<>'approved'/);
  assert.match(procurementSql, /purchase_orders_workspace_idempotency_uidx/);
  assert.match(procurementSql, /idempotency_conflict/);
});

test("receiving and stock movement remain transactional RPC operations", () => {
  assert.match(tab, /india_part4_receive_purchase_order/);
  assert.match(tab, /india_part4_transfer_stock/);
  assert.match(tab, /p_idempotency_key/);
});

test("cycle counts preserve stale-snapshot protection and manager approval", () => {
  for (const rpc of ["main_workspace_list_stock_counts", "main_workspace_create_stock_count", "main_workspace_set_stock_count_line", "main_workspace_submit_stock_count", "main_workspace_approve_stock_count"]) {
    assert.ok(counts.includes(rpc), `Missing stock count RPC: ${rpc}`);
  }
  assert.match(countSql, /stock_changed_since_count_started/);
  assert.match(countSql, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role\]\)/);
  assert.match(counts, /role/);
});

test("serial and batch controls retain workspace-scoped traceability and auditable quality actions", () => {
  assert.match(serials, /main_workspace_list_inventory_serials/);
  assert.match(serials, /main_workspace_register_inventory_serials/);
  assert.match(quality, /main_workspace_list_batch_quality/);
  assert.match(quality, /main_workspace_set_batch_quality/);
  assert.match(qualitySql, /batch_quality_events_are_immutable/);
  assert.match(qualitySql, /expired_batch_cannot_be_released/);
  assert.match(qualitySql, /manager_approval_required/);
});

test("warehouse logistics retains reservation-aware dispatch and immutable movement history", () => {
  for (const rpc of ["main_workspace_list_warehouse_logistics", "main_workspace_create_warehouse_bin", "main_workspace_putaway_to_bin", "main_workspace_move_between_bins", "main_workspace_reserve_stock", "main_workspace_release_stock_reservation", "main_workspace_dispatch_from_bin"]) {
    assert.ok(logistics.includes(rpc), `Missing warehouse logistics RPC: ${rpc}`);
  }
  assert.match(logisticsSql, /stock_reserved_for_other_documents/);
  assert.match(logisticsSql, /inventory_bin_movements_are_immutable/);
  assert.match(logisticsSql, /quarantine/);
});

test("intelligence is advisory only and never submits a purchase order automatically", () => {
  assert.match(intelligence, /Prepare purchase-order draft/);
  assert.match(intelligence, /No automatic purchasing/);
  assert.doesNotMatch(intelligence, /supabase\.rpc|supabase\.from/);
  assert.match(tab, /supplierId:"",supplier:"",reference:"",expected:"",notes:""/);
  assert.match(tab, /setShowOrderForm\(true\)/);
});
test("supplier returns are receipt-scoped, idempotent and post negative stock movements", () => {
  assert.match(tab, /\["returns","Supplier returns"/);
  assert.match(tab, /WorkspaceSupplierPurchaseReturns user=\{workspaceUser\}/);
  assert.match(supplierReturns, /main_workspace_list_purchase_returns/);
  assert.match(supplierReturns, /main_workspace_create_purchase_return/);
  assert.match(supplierReturns, /credit note fields are reference evidence only/i);
  assert.match(supplierReturnSql, /return_exceeds_received_quantity/);
  assert.match(supplierReturnSql, /purchase_return_items/);
  assert.match(supplierReturnSql, /'supplier_return',-v_quantity/);
  assert.match(supplierReturnSql, /pg_advisory_xact_lock/);
  assert.match(supplierReturnSql, /has_ws_role\(p_workspace_id,array\['admin'::app_role,'manager'::app_role\]\)/);
});

test("Part 8 procurement controls are integrated into the single Inventory & Procurement workspace", () => {
  assert.match(tab, /\["governance","Procurement controls"/);
  assert.match(tab, /WorkspaceProcurementGovernance user=\{workspaceUser\}/);
  assert.match(governance, /main_workspace_get_procurement_approval_policy/);
  assert.match(governance, /main_workspace_set_procurement_approval_policy/);
  assert.match(governance, /Fast-lane approval policy/);
  assert.match(governance, /main_workspace_review_purchase_order/);
  assert.match(governance, /main_workspace_revise_purchase_order/);
  assert.match(governance, /main_workspace_create_supplier_quote/);
  assert.match(governance, /main_workspace_set_supplier_quote_status/);
  assert.match(governance, /main_workspace_match_supplier_bill/);
  assert.match(governance, /main_workspace_list_procurement_comparison/);
});

test("Part 8 PO approval is required before receiving and stores a review snapshot", () => {
  assert.match(governanceSql, /approval_status text not null default 'approved'/);
  assert.match(governanceSql, /alter column approval_status set default 'pending'/);
  assert.match(governanceSql, /approved_snapshot jsonb/);
  assert.match(governanceSql, /purchase_receipt_requires_approved_order/);
  assert.match(governanceSql, /purchase_order_approval_required/);
  assert.match(governanceSql, /main_workspace_review_purchase_order/);
  assert.match(governanceSql, /purchase_order_not_reviewable/);
  assert.match(governanceSql, /workspace_procurement_approval_policies/);
  assert.match(governanceSql, /main_workspace_apply_po_approval_policy/);
  assert.match(governanceSql, /not_required/);
  assert.match(governanceTest, /Low-value PO should pass configured approval threshold/);
  assert.match(governanceTest, /Goods receipt must be blocked until PO approval/);
});

test("Part 8 captures supplier quotations and compares supplier bills against PO and receipts", () => {
  assert.match(governanceSql, /supplier_purchase_quotes/);
  assert.match(governanceSql, /supplier_purchase_quote_items/);
  assert.match(governanceSql, /supplier_purchase_bills/);
  assert.match(governanceSql, /currency_mismatch/);
  assert.match(governanceSql, /received_value/);
  assert.match(governanceSql, /match_status/);
  assert.match(governanceSql, /returned_quantity/);
  assert.match(governanceSql, /currency_code\x27,coalesce\(po\.currency_code/);
  assert.match(governanceSql, /quote_reference_conflict/);
  assert.match(governanceSql, /bill_reference_conflict/);
  assert.match(governanceSql, /pg_advisory_xact_lock/);
  assert.match(governanceTest, /Three-way bill matching/);
});

test("Part 8 exposes a scoped read-only v1 inventory API with admin-managed one-time keys", () => {
  assert.match(governance, /WorkspaceInventoryApiAccess user=\{user\}/);
  assert.match(apiAccess, /main_workspace_create_inventory_api_key/);
  assert.match(apiAccess, /main_workspace_list_inventory_api_keys/);
  assert.match(apiAccess, /main_workspace_revoke_inventory_api_key/);
  assert.match(apiFunction, /x-plivex-api-key/);
  assert.match(apiFunction, /inventory:read/);
  assert.match(apiFunction, /procurement:read/);
  assert.match(apiFunction, /consume_inventory_api_rate_limit/);
  assert.match(apiFunction, /next_cursor/);
  assert.match(apiFunction, /invalid_cursor/);
  assert.match(apiFunction, /X-RateLimit-Limit/);
  assert.match(apiMigration, /token_hash text not null unique/);
  assert.match(apiMigration, /workspace_id text not null/);
  assert.match(apiMigration, /service_role/);
  assert.match(apiTest, /one-way hash/);
  assert.match(apiTest, /rate limited/);
});
