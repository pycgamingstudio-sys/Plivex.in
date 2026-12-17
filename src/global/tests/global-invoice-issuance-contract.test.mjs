import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/202611150011_global_invoice_issuance_and_refunds.sql", import.meta.url), "utf8");
const edge = readFileSync(new URL("../../../supabase/functions/global-invoices/index.ts", import.meta.url), "utf8");
const panel = readFileSync(new URL("../../components/global/GlobalInvoicesPanel.jsx", import.meta.url), "utf8");
const home = readFileSync(new URL("../../pages/Home.jsx", import.meta.url), "utf8");
const history = readFileSync(new URL("../../pages/InvoiceHistory.jsx", import.meta.url), "utf8");
const stores = readFileSync(new URL("../../lib/stores.js", import.meta.url), "utf8");
const customerInvoiceLinkMigration = readFileSync(new URL("../../../supabase/migrations/20261217123000_customer_invoice_client_link.sql", import.meta.url), "utf8");

test("Global invoice issuance is server-authoritative and initially GB-only", () => {
  assert.match(migration, /v_workspace\.country_code <> 'GB'/);
  assert.match(migration, /v_workspace\.currency_code <> 'GBP'/);
  assert.match(migration, /upper\(coalesce\(v_profile\.tax_registration_type,''\)\) <> 'VAT'/);
  assert.match(migration, /tax_category','standard-rated'/);
  assert.match(migration, /'rate_bps',2000/);
  assert.match(migration, /round\(v_line_base::numeric \* 2000 \/ 10000\)/);
  assert.match(migration, /round\(v_line_base::numeric \* 2000 \/ 12000\)/);
});

test("Official invoice numbers are serialized and unique per workspace/year", () => {
  assert.match(migration, /create table if not exists global\.invoice_number_sequences/);
  assert.match(migration, /primary key \(workspace_id, invoice_year\)/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /on conflict\(workspace_id,invoice_year\) do update/);
  assert.match(migration, /INV-GB-/);
});

test("Issued invoice headers, lines, and refund ledger are immutable", () => {
  assert.match(migration, /global\.guard_issued_invoice_immutability/);
  assert.match(migration, /Issued invoice content and tax snapshot are immutable/);
  assert.match(migration, /global\.guard_issued_invoice_items/);
  assert.match(migration, /Issued invoice lines are immutable/);
  assert.match(migration, /global\.guard_invoice_refund_append_only/);
  assert.match(migration, /global\.guard_invoice_payment_append_only/);
  assert.match(migration, /issuance_request_fingerprint/);
});

test("Refund and reconciliation RPCs are service-role only", () => {
  assert.match(migration, /create table if not exists global\.invoice_refunds/);
  assert.match(migration, /amount_refunded_minor/);
  assert.match(migration, /global_record_invoice_refund/);
  assert.match(migration, /global_list_invoice_reconciliation/);
  assert.match(migration, /grant execute on function public\.global_issue_invoice\(uuid,uuid,uuid,jsonb,uuid\) to service_role/);
  assert.match(migration, /grant execute on function public\.global_record_invoice_refund\(uuid,uuid,uuid,bigint,text,date,text,text,text,uuid\) to service_role/);
  assert.match(migration, /grant execute on function public\.global_list_invoice_reconciliation\(uuid,uuid,integer\) to service_role/);
});

test("Global invoice Edge Function exposes issue, refund and reconciliation actions", () => {
  assert.match(edge, /body\.action === "issue"/);
  assert.match(edge, /global_issue_invoice/);
  assert.match(edge, /body\.action === "record_refund"/);
  assert.match(edge, /global_record_invoice_refund/);
  assert.match(edge, /body\.action === "list_reconciliation"/);
  assert.match(edge, /global_list_invoice_reconciliation/);
});

test("Global invoice workspace exposes PDF, WhatsApp/email share, payment, refund and reconciliation", () => {
  assert.match(panel, /new jsPDF\(\{ orientation:"portrait", unit:"mm", format:"a4" \}\)/);
  assert.match(panel, /wa\.me/);
  assert.match(panel, /mailto:/);
  assert.match(panel, /record_payment/);
  assert.match(panel, /record_refund/);
  assert.match(panel, /list_reconciliation/);
  assert.match(panel, /GlobalTaxEditor/);
});

test("Unified Main Workspace issues explicitly confirmed commercial invoices through the public-schema RPC", async () => {
  const canonicalSave = readFileSync(new URL("../../../supabase/functions/save-invoice/index.ts", import.meta.url), "utf8");
  const unifiedMigration = readFileSync(new URL("../../../supabase/migrations/20261120043115_unified_workspace_commercial_invoice_issuance.sql", import.meta.url), "utf8");
  assert.match(canonicalSave, /body\?\.issue_invoice === true/);
  assert.match(canonicalSave, /save_and_issue_commercial_invoice/);
  assert.match(canonicalSave, /\["not_applicable","calculated"\]\.includes\(calculation\?\.status\)/);
  assert.match(canonicalSave, /taxDb\.rpc\("save_and_issue_tax_invoice"/);
  assert.match(unifiedMigration, /create or replace function public\.save_and_issue_commercial_invoice/);
  assert.match(unifiedMigration, /noTaxConfirmed/);
  assert.match(unifiedMigration, /set_config\('plivex\.invoice_issuance','on',true\)/);
  assert.match(unifiedMigration, /Issued invoice content is immutable/);
  assert.match(home, /const issuedInvoice = saved\.issued/);
  assert.match(home, /\["not_applicable","calculated"\]\.includes\(globalTaxCalculation\.status\)/);
  assert.match(stores, /issue_invoice: isGlobalWorkspaceInvoice && issueInvoice/);
  assert.match(history, /isDraft/);
});

test("Unified Main Workspace tax issuance requires verified snapshots and preserves India", async () => {
  const canonicalSave = readFileSync(new URL("../../../supabase/functions/save-invoice/index.ts", import.meta.url), "utf8");
  const unifiedMigration = readFileSync(new URL("../../../supabase/migrations/20261120043115_unified_workspace_commercial_invoice_issuance.sql", import.meta.url), "utf8");
  const taxMigration = readFileSync(new URL("../../../supabase/migrations/20261215090000_main_workspace_tax_invoice_issuance.sql", import.meta.url), "utf8");
  assert.match(canonicalSave, /save_and_issue_tax_invoice/);
  assert.match(taxMigration, /v_settings\.country_code not in \('GB','US','AE','CA','AU','SG'\)/);
  assert.match(taxMigration, /ruleSnapshot/);
  assert.match(taxMigration, /grant execute on function public\.save_and_issue_tax_invoice.*to service_role/);
  assert.match(unifiedMigration, /unverified_non_india_tax_components_not_allowed/);
  assert.match(unifiedMigration, /if v_country <> 'IN' then/);
  assert.match(unifiedMigration, /save_invoice\(/);
});

test("canonical invoices link to one verified workspace CRM client without direct table writes", () => {
  const canonicalSave = readFileSync(new URL("../../../supabase/functions/save-invoice/index.ts", import.meta.url), "utf8");
  assert.ok(canonicalSave.includes('db.rpc("main_workspace_link_invoice_client"'));
  assert.ok(canonicalSave.includes("p_create_if_missing: countryCode !== \"IN\" && body?.issue_invoice !== true"));
  assert.ok(canonicalSave.includes("customer_link_warning"));
  assert.ok(customerInvoiceLinkMigration.includes("security definer"));
  assert.ok(customerInvoiceLinkMigration.includes("public.has_ws_role"));
  assert.ok(customerInvoiceLinkMigration.includes("c.workspace_id = p_workspace_id"));
  assert.ok(customerInvoiceLinkMigration.includes("regexp_replace"));
  assert.ok(customerInvoiceLinkMigration.includes("update public.invoices"));
});

test("Global invoice manager fails closed until backend migration and Edge Function are ready", () => {
  assert.match(panel, /action:"capabilities"/);
  assert.match(panel, /issuanceReady:false, commercialIssuanceReady:false, ledgerReady:false/);
  assert.match(panel, /backendCapabilities\.issuanceReady/);
  assert.match(panel, /backendCapabilities\.commercialIssuanceReady/);
  assert.match(panel, /backendCapabilities\.ledgerReady/);
});
