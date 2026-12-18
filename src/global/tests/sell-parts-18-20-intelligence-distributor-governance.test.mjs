import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218170000_sell_parts_18_19_20_intelligence_distributors_governance.sql", import.meta.url), "utf8");
const intelligence = readFileSync(new URL("../../../src/components/workspace/WorkspaceSalesIntelligence.jsx", import.meta.url), "utf8");
const distributors = readFileSync(new URL("../../../src/components/workspace/WorkspaceDistributorNetwork.jsx", import.meta.url), "utf8");
const customerRfq = readFileSync(new URL("../../../src/components/workspace/CustomerDistributorRFQ.jsx", import.meta.url), "utf8");
const governance = readFileSync(new URL("../../../src/components/workspace/WorkspaceSalesGovernance.jsx", import.meta.url), "utf8");
const einvoice = readFileSync(new URL("../../../src/components/workspace/WorkspaceEInvoice.jsx", import.meta.url), "utf8");
const salesPage = readFileSync(new URL("../../../src/components/workspace/WorkspaceSalesDocuments.jsx", import.meta.url), "utf8");
const portalPage = readFileSync(new URL("../../../src/pages/CustomerPortalPage.jsx", import.meta.url), "utf8");

test("Part 18 analytics is workspace-authorized and keeps actuals separate from forecast", () => {
  assert.ok(migration.includes("main_workspace_sales_intelligence"));
  assert.ok(migration.includes("has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role])"));
  assert.ok(migration.includes("'monthly_actuals'"));
  assert.ok(migration.includes("'forecast'"));
  assert.ok(migration.includes("'currency_totals'"));
  assert.ok(migration.includes("'product_demand_forecast'"));
  assert.ok(migration.includes("three_completed_month_average"));
  assert.ok(intelligence.includes("Sales intelligence"));
  assert.ok(intelligence.includes("Stockout risk"));
  assert.ok(intelligence.includes("Actual totals by currency"));
  assert.ok(migration.includes("group by si.stock_id,upper(coalesce(o.currency_code,v_currency,'UNK'))"));
  assert.ok(migration.includes("actor_id uuid,"));
});

test("Part 19 distributor RFQs are tied to verified customer portal grants and workspace products", () => {
  assert.ok(migration.includes("global.customer_portal_access"));
  assert.ok(migration.includes("main_workspace_create_distributor_rfq"));
  assert.ok(migration.includes("v_distributor.price_list_id is not null"));
  assert.ok(migration.includes("v_distributor.price_list_id is null"));
  assert.ok(migration.includes("where t.workspace_id=p_workspace_id and t.price_list_id=v_distributor.price_list_id"));
  assert.ok(migration.includes("global_customer_portal_list_distributor_catalog"));
  assert.ok(migration.includes("main_workspace_list_distributor_rfqs"));
  assert.ok(migration.includes("foreign key(workspace_id,client_id)"));
  assert.ok(distributors.includes("main_workspace_upsert_distributor"));
  assert.ok(distributors.includes("main_workspace_list_sales_price_lists"));
  assert.ok(customerRfq.includes("main_workspace_create_distributor_rfq"));
  assert.ok(portalPage.includes("CustomerDistributorRFQ"));
});

test("Part 20 governance approval, export and security events are auditable and workspace-scoped", () => {
  assert.ok(migration.includes("workspace_sales_governance"));
  assert.ok(migration.includes("workspace_sales_export_requests"));
  assert.ok(migration.includes("workspace_sales_security_events"));
  assert.ok(migration.includes("main_workspace_decide_sales_export"));
  assert.ok(migration.includes("sales.price_approval_required"));
  assert.ok(migration.includes("require_discount_approval"));
  assert.ok(migration.includes("require_price_override_approval"));
  assert.ok(governance.includes("Enterprise governance & security"));
  assert.ok(governance.includes("main_workspace_request_sales_export"));
  assert.ok(salesPage.includes("WorkspaceSalesGovernance"));
  assert.ok(einvoice.includes("Global e-invoicing"));
  assert.ok(einvoice.includes("main_workspace_set_einvoice_provider_config"));
  assert.ok(salesPage.includes("WorkspaceEInvoice"));
});

test("Tax Engine tables and tax calculation fields are not modified by Parts 18-20", () => {
  assert.doesNotMatch(migration, /alter table public\.(invoices|invoice_items|tax_rules)\b/i);
  assert.doesNotMatch(migration, /tax_rate\s*=/i);
  assert.doesNotMatch(migration, /tax_value\s*=/i);
});
