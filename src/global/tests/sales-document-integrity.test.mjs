import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration=readFileSync(new URL("../../../supabase/migrations/20261128140000_main_workspace_sales_idempotency_hardening.sql",import.meta.url),"utf8");
const panel=readFileSync(new URL("../../components/workspace/WorkspaceSalesDocuments.jsx",import.meta.url),"utf8");
const reservationMigration=readFileSync(new URL("../../../supabase/migrations/20261128190000_main_workspace_sales_challan_reservations.sql",import.meta.url),"utf8");

test("Main Workspace sales documents bind each idempotency key to a canonical request fingerprint",()=>{
  for(const table of ["sales_orders","delivery_challans","credit_debit_notes"]){
    assert.match(migration,new RegExp("alter table public\\."+table+" add column request_fingerprint text"));
    assert.match(migration,new RegExp(table+"_request_fingerprint_format"));
  }
  assert.equal((migration.match(/pg_catalog\.sha256\(/g)||[]).length,3);
  assert.equal((migration.match(/pg_advisory_xact_lock\(/g)||[]).length,3);
  assert.equal((migration.match(/reason','idempotency_conflict/g)||[]).length,3);
  assert.match(migration,/request_fingerprint is distinct from v_fingerprint/);
});

test("Delivery challans reject duplicate order-item lines in one request",()=>{
  assert.match(migration,/duplicate_challan_item/);
  assert.match(migration,/jsonb_array_elements\(p_items\) as x\(item\)/);
});

test("A sales order cannot be marked fulfilled until all ordered quantities have dispatched or been received",()=>{
  assert.match(migration,/fulfillment_incomplete/);
  assert.match(migration,/dc\.status in \('dispatched','received'\)/);
  assert.match(migration,/sum\(dci\.quantity\)/);
});

test("Draft delivery challans reserve quantities without prematurely marking the order fulfilled",()=>{
  assert.match(migration,/dc\.status in \('draft','dispatched','received'\)/);
  assert.doesNotMatch(migration,/update public\.sales_orders set status='partially_fulfilled',updated_at=now\(\) where id=v_order\.id/);
  assert.match(migration,/returning id,sales_order_id into v_found,v_sales_order/);
  assert.match(migration,/then 'fulfilled'[\s\S]*then 'partially_fulfilled'[\s\S]*else 'confirmed' end/);
});

test("Dispatched or received fulfilment cannot be erased by cancellation",()=>{
  assert.match(migration,/shipped_order_cannot_be_cancelled/);
  assert.match(migration,/dc\.status in \('dispatched','received'\)/);
  assert.match(migration,/p_status='cancelled' and status='draft'/);
});

test("Sales document UI retains each idempotency key until a successful save",()=>{
  assert.match(panel,/orderKey/);
  assert.match(panel,/noteKey/);
  assert.match(panel,/challanKeys/);
  assert.match(panel,/if\(ok\)\{setOrderKey\(crypto\.randomUUID\(\)\);setOrderForm\(emptyOrder\(\)\);\}/);
});

test("Sales RPCs validate JSON arrays safely and reject non-finite quantities",()=>{
  assert.match(migration,/jsonb_array_length\(case when jsonb_typeof\(p_items\)='array' then p_items else '\[\]'::jsonb end\)/);
  assert.match(migration,/v_qty::text in \('NaN','Infinity','-Infinity'\)/);
  assert.match(migration,/sqlstate in \('22P02','22003'\)/);
});

test("Sales order UI subtracts draft-reserved quantities before creating another challan",()=>{
  assert.match(reservationMigration,/'reserved_quantity'/);
  assert.match(reservationMigration,/dc\.status in \('draft','dispatched','received'\)/);
  assert.match(panel,/i\.reserved_quantity\?\?i\.delivered_quantity\?\?0/);
  assert.match(panel,/All order quantities are already reserved or delivered/);
});


test("Concurrent credit-note creation is serialized by locking the source invoice",()=>{
 assert.match(migration,/Serialize credit-note balance checks per invoice/);
 assert.match(migration,/from public\.invoices where workspace_id=p_workspace_id and id=p_invoice_id for update/);
 assert.match(migration,/credit_exceeds_remaining_invoice_total/);
});


test("Sales document creation controls match the server-side role matrix",()=>{
 assert.match(panel,/canCreateOrders=\["admin","manager"\]/);
 assert.match(panel,/canCreateNotes=\["admin","manager","accountant"\]/);
 assert.match(panel,/canCreateOrders&&<form onSubmit=\{createOrder\}/);
 assert.match(panel,/canCreateNotes&&<form onSubmit=\{createNote\}/);
});


test("Sales-order cancellation releases draft challan reservations and serializes against dispatch",()=>{
 assert.match(migration,/Lock the order before inspecting fulfilment or changing its state/);
 assert.match(migration,/with cancelled_challans as \([\s\S]*status='cancelled'[\s\S]*sales_order_cancelled/);
 assert.match(migration,/select sales_order_id,status into v_sales_order[\s\S]*for update/);
 assert.match(migration,/sales_order_not_dispatchable/);
 assert.match(migration,/shipped_order_cannot_be_cancelled/);
});


test("Sales order, delivery challan and credit-note transitions enforce separate roles",()=>{
 assert.match(migration,/sales_order_manager_required/);
 assert.match(migration,/challan_permission_required/);
 assert.match(migration,/credit_note_permission_required/);
 assert.match(panel,/canHandleChallans=\["admin","manager","storekeeper"\]/);
 assert.match(panel,/canCreateOrders&&<button/);
 assert.match(panel,/>Confirm<\/button>/);
 assert.match(panel,/canHandleChallans&&<button/);
 assert.match(panel,/>Dispatch<\/button>/);
 assert.match(panel,/canCreateNotes&&<>/);
 assert.match(panel,/>Issue note<\/button>/);
});


test("Draft sales orders and challans expose cancellation controls that release reservations",()=>{
 assert.match(panel,/Cancel order/);
 assert.match(panel,/Draft challan cancelled; reserved quantities released/);
 assert.match(panel,/sales_order",o\.id,"cancelled"/);
 assert.match(panel,/delivery_challan",c\.id,"cancelled"/);
});


test("Sales document status transitions return duplicate success after an ambiguous retry",()=>{
 assert.match(migration,/v_current_status=p_status then return jsonb_build_object\('ok',true,'duplicate',true\)/);
 assert.match(migration,/select status into v_current_status from public\.sales_orders[\s\S]*for update/);
 assert.match(migration,/select sales_order_id,status into v_sales_order,v_current_status/);
 assert.match(migration,/select invoice_id,amount,status,note_type into v_invoice,v_amount,v_current_status,v_note_type/);
});
