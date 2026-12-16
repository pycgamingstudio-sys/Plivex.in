import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261120043115_unified_workspace_commercial_invoice_issuance.sql", import.meta.url), "utf8");
const taxMigration = readFileSync(new URL("../../../supabase/migrations/20261215090000_main_workspace_tax_invoice_issuance.sql", import.meta.url), "utf8");
const edge = readFileSync(new URL("../../../supabase/functions/save-invoice/index.ts", import.meta.url), "utf8");
const quotationModal = readFileSync(new URL("../../components/dashboard/sales/QuotationModal.jsx", import.meta.url), "utf8");
const salesTab = readFileSync(new URL("../../components/dashboard/SalesTab.jsx", import.meta.url), "utf8");
const home = readFileSync(new URL("../../pages/Home.jsx", import.meta.url), "utf8");
const stores = readFileSync(new URL("../../lib/stores.js", import.meta.url), "utf8");
const sharing = readFileSync(new URL("../../lib/invoiceShare.js", import.meta.url), "utf8");
const publicPage = readFileSync(new URL("../../pages/PublicInvoicePage.jsx", import.meta.url), "utf8");
const sanitizer = readFileSync(new URL("../../../supabase/functions/_shared/public-invoice-sanitizer.mjs", import.meta.url), "utf8");
const designs = readFileSync(new URL("../../components/invoice/designs.jsx", import.meta.url), "utf8");
const shareEdge = readFileSync(new URL("../../../supabase/functions/invoice-share/index.ts", import.meta.url), "utf8");

test("Main Workspace commercial issuance is limited to the six non-India country/currency pairs", () => {
  assert.match(migration, /v_settings\.country_code not in \('GB','US','AE','CA','AU','SG'\)/);
  for (const [country, currency] of [["GB","GBP"],["US","USD"],["AE","AED"],["CA","CAD"],["AU","AUD"],["SG","SGD"]]) {
    assert.ok(migration.includes("v_settings.country_code='" + country + "' and v_settings.currency_code<>'" + currency + "'"));
  }
  assert.doesNotMatch(migration, /v_settings\.country_code not in \([^)]*'IN'/);
});

test("Issuance requires an authenticated admin/manager, seller identity, customer, dates and explicit no-tax attestation", () => {
  assert.match(migration, /v_role not in \('admin','manager'\)/);
  assert.match(migration, /v_profile\.name/);
  assert.match(migration, /v_profile\.address/);
  assert.match(migration, /client_name/);
  assert.match(migration, /noTaxConfirmed/);
  assert.match(migration, /Due date cannot be earlier than the issue date/);
});

test("Commercial issuance is atomic, idempotent and assigns a server-side country/year invoice number", () => {
  assert.match(migration, /public\.save_invoice\(/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /issue_request_key/);
  assert.match(migration, /issue_request_hash/);
  assert.match(migration, /md5\(coalesce\(_data/);
  assert.match(migration, /v_existing\.issue_request_hash is distinct from v_request_hash/);
  assert.match(migration, /primary key \(workspace_id, invoice_year\)/);
  assert.match(migration, /'INV-'\|\|v_settings\.country_code/);
  assert.match(migration, /'documentStatus','issued'/);
});

test("Issued invoice header and lines cannot be edited or deleted", () => {
  assert.match(migration, /guard_issued_workspace_invoice/);
  assert.match(migration, /current_user = 'postgres' and coalesce\(current_setting\('plivex\.invoice_issuance'/);
  assert.match(migration, /Issued invoice content is immutable/);
  assert.match(migration, /new\.issue_request_hash is distinct from old\.issue_request_hash/);
  assert.match(migration, /guard_issued_workspace_invoice_items/);
  assert.match(migration, /Issued invoice lines are immutable/);
  assert.match(migration, /if v_country='IN' then return new/);
  assert.ok(migration.includes("coalesce(v_country,'')<>'IN'"));
});

test("Edge Function routes commercial and verified tax issuance through their protected RPCs", () => {
  assert.match(edge, /body\?\.issue_invoice === true/);
  assert.match(edge, /\["not_applicable","calculated"\]\.includes\(calculation\?\.status\)/);
  assert.match(edge, /save_and_issue_commercial_invoice/);
  assert.match(edge, /taxDb\.rpc\("save_and_issue_tax_invoice"/);
  assert.match(edge, /_actor_id: user\.id/);
  assert.match(taxMigration, /grant execute on function public\.save_and_issue_tax_invoice\(jsonb,jsonb,uuid,uuid,uuid\) to service_role/);
  assert.match(taxMigration, /revoke all on function public\.save_and_issue_tax_invoice/);
  assert.match(taxMigration, /set_config\('request\.jwt\.claim\.sub'/);
  assert.match(taxMigration, /ruleSnapshot/);
  assert.match(taxMigration, /Inclusive tax calculation does not reconcile/);
  assert.match(taxMigration, /Exclusive tax calculation does not reconcile/);
  assert.match(taxMigration, /v_invoice\.discount_type = 'percent'/);
  assert.match(taxMigration, /Inclusive tax calculation does not reconcile/);
  assert.match(taxMigration, /'taxStatus','calculated'/);
  assert.match(taxMigration, /tax_value=v_tax_minor::numeric\/100/);
});

test("Main Workspace renders issued PDF state only after server confirms issuance", () => {
  assert.match(stores, /issue_invoice: isGlobalWorkspaceInvoice && issueInvoice/);
  assert.match(stores, /issue_idempotency_key/);
  assert.match(home, /\["not_applicable","calculated"\]\.includes\(globalTaxCalculation\.status\)/);
  assert.match(home, /globalTaxCalculation\.status === "calculated" \? "tax_invoice"/);
  assert.match(home, /const issuedInvoice = saved\.issued/);
});

test("Quotation-to-invoice conversion carries the saved tax context and estimate for fresh invoice recalculation", () => {
  assert.match(quotationModal, /const taxContext = \{/);\n  assert.match(quotationModal, /tax_context:taxContext/);
  assert.match(quotationModal, /destinationJurisdiction:/);
  assert.match(quotationModal, /collectionObligationAttested:collectionAttested/);
  assert.match(salesTab, /globalTax: qt\.taxContext \|\| null/);
  assert.match(salesTab, /quotationTaxEstimate: qt\.taxEstimate \|\| null/);
  assert.match(salesTab, /discountType: usePercentDiscount \? "percent" : "flat"/);
  assert.match(salesTab, /Shipping from quotation/);
  assert.match(salesTab, /globalDraftRequestId: null/);
  assert.match(salesTab, /id: null/);
  assert.match(salesTab, /quotationTaxEstimate: qt\.taxEstimate \|\| null/);
});

test("Unified invoice sharing uses the canonical public invoice ledger for every country", () => {
  assert.match(sharing, /invoke\("invoice-share"/);
  assert.doesNotMatch(sharing, /global-invoice-share/);
});

test("Public invoice links distinguish issued commercial invoices from drafts and show tax disclosure", () => {
  assert.match(sanitizer, /"is_draft"/);
  assert.match(sanitizer, /"document_type", "document_status", "tax_status", "tax_disclosure"/);
  assert.match(publicPage, /DRAFT — NOT ISSUED/);
  assert.match(publicPage, /COMMERCIAL INVOICE/);
  assert.match(publicPage, /taxDisclosure/);
  assert.match(designs, /invoiceDocumentTitle\(invoice\)/);
  assert.match(designs, /Commercial Invoice/);
  assert.match(shareEdge, /is_draft,subtotal,discount,tax_value/);
});

test("Unified invoice reminders are enabled for all Main Workspace countries and localized by currency", () => {
  const history = readFileSync(new URL("../../pages/InvoiceHistory.jsx", import.meta.url), "utf8");
  const scheduler = readFileSync(new URL("../../../supabase/functions/sweep-invoice-reminders/index.ts", import.meta.url), "utf8");
  assert.match(history, /APP_EDITION === "global" \|\| !view\?\.id/);
  assert.doesNotMatch(history, /user\?\.country_code !== "IN"/);
  assert.match(scheduler, /localeForCurrency/);
  assert.match(scheduler, /en-GB/);
  assert.match(scheduler, /en-AE/);
});
