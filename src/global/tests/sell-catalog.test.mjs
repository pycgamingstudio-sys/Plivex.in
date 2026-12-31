import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../../pages/ServiceCatalog.jsx");
const stock = read("../../components/dashboard/StockTab.jsx");
const stores = read("../../lib/stores.js");
const records = read("../../../supabase/functions/workspace-records/index.ts");
const registry = read("../../lib/moduleRegistry.js");
const quotation = read("../../components/dashboard/sales/QuotationModal.jsx");
const salesDocuments = read("../../components/workspace/WorkspaceSalesDocuments.jsx");
const invoiceEditor = read("../../components/invoice/InvoiceEditor.jsx");
const notePdf = read("../../lib/creditDebitNotePdf.js");
const quickTemplates = read("../../pages/QuickTemplates.jsx");
const templateMigration = read("../../../supabase/migrations/20261217200001_workspace_invoice_templates.sql");
const quotationMigration = read("../../../supabase/migrations/20261217210000_workspace_quotation_commercial_snapshot.sql");

test("Sell Items & Services composes the canonical workspace stock and service records", () => {
  assert.match(page, /import StockTab from "@\/components\/dashboard\/StockTab"/);
  assert.match(page, /loadList\(KEYS\.services\)/);
  assert.match(page, /saveList\(KEYS\.services/);
  assert.match(page, /Products & stock/);
  assert.match(page, /Reusable services/);
  assert.match(stores, /stock:\s*\{/);
  assert.match(stores, /services:\s*\{/);
  assert.match(records, /stock:\s*\[/);
  assert.match(records, /services:\s*\[/);
});

test("Sell catalogue reuses the existing product capabilities instead of a duplicate inventory model", () => {
  for (const field of ["sku", "barcode", "variantOf", "quantity", "unit", "lowStock", "imagePath"]) {
    assert.ok(stock.includes(field), "existing stock field: " + field);
  }
  assert.match(stock, /product-images/);
  assert.match(page, /<StockTab\s*\/>/);
  assert.doesNotMatch(page, /create table|supabase\.from\("products"\)/i);
});

test("Sell service editor validates rates and remains country-aware without owning tax calculation", () => {
  assert.match(page, /Number\.isFinite\(rate\)\s*\|\|\s*rate\s*<\s*0/);
  assert.match(page, /taxRate\s*<\s*0\s*\|\|\s*taxRate\s*>\s*100/);
  assert.match(page, /user\?\.country_code\s*===\s*"IN"/);
  assert.match(page, /formatMoney\(Number\(service\.rate/);
  assert.doesNotMatch(page, /calculateTax|tax-engine|workspace-quotation-tax/i);
});

test("Sell module registry continues to expose the single Items & Services route", () => {
  assert.match(registry, /entry\("catalog",\s*"sell",\s*"Items & services",\s*"\/service-catalog"/);
});

test("quotations can select saved products and services without changing the tax calculation contract", () => {
  assert.match(quotation, /loadList\(KEYS\.stock\)/);
  assert.match(quotation, /loadList\(KEYS\.services\)/);
  assert.match(quotation, /selectCatalogItem/);
  assert.match(quotation, /catalogRef: record\.id, catalogType: type/);
  assert.match(quotation, /quoteAmounts\(form\)/);
  assert.match(read("../../lib/quoteAmounts.js"), /unit_price_minor: toMinor\(item\.rate\)/);
  assert.match(quotation, /items: form\.items/);
  assert.match(quotation, /workspace-quotation-tax/);
});

test("quotation workspace mapper preserves customer, commercial terms, discounts and presentation after reload", () => {
  for (const field of ["client_email", "business_name", "shipping", "flat_discount", "pct_discount", "payment_instructions", "terms", "notes", "attachment_name", "signature", "design", "tax_context"]) {
    assert.ok(records.includes(field), "workspace-records field: " + field);
    assert.ok(stores.includes(field), "workspace mapper field: " + field);
  }
  assert.match(stores, /clientEmail: str\(r\.client_email\)/);
  assert.match(stores, /terms: str\(r\.terms\)/);
  assert.match(stores, /taxContext: r\.tax_context/);
  assert.match(stores, /status: i\.status === "sent" \? "sent" : "draft"/);
  assert.match(records, /validateQuotationValues/);
  assert.match(records, /pct_discount.*100/);
  assert.match(records, /tax_estimate.*12000/);
});

test("quotation commercial snapshot migration adds constrained workspace persistence columns", () => {
  for (const column of ["client_email", "business_name", "shipping", "flat_discount", "pct_discount", "payment_instructions", "terms", "attachment_name", "signature", "design", "tax_context"]) {
    assert.match(quotationMigration, new RegExp("add column if not exists " + column));
  }
  assert.match(quotationMigration, /pct_discount between 0 and 100/);
  assert.match(quotationMigration, /design in \('classic','modern','minimal','executive','elegant'\)/);
  assert.match(quotationMigration, /octet_length\(tax_context::text\) <= 16000/);
  assert.match(quotationMigration, /add column if not exists client_email/);
});

test("new quotations remain drafts and never display fabricated payment accounts", () => {
  assert.match(quotation, /status: "draft"/);
  assert.match(quotation, /QTN-\$\{new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
  assert.match(quotation, /crypto\.randomUUID\(\)\.slice\(0, 8\)/);
  assert.match(quotation, /Payment instructions/);
  assert.match(quotation, /verified bank or UPI details/);
  assert.doesNotMatch(quotation, /501000123456789|623400987654321|30012345678901|910000456789012/);
});

test("sales orders reuse saved services and stock records and reload when role access changes", () => {
  assert.match(salesDocuments, /loadList\(KEYS\.services\)/);
  assert.match(salesDocuments, /selectService/);
  assert.match(salesDocuments, /selectStockItem/);
  assert.match(salesDocuments, /service\.rate/);
  assert.match(salesDocuments, /stock\?\.price/);
  assert.match(salesDocuments, /\},\[workspaceId,canHandleChallans\]\)/);
});

test("interrupted draft sales-order setup can be completed without creating a duplicate", () => {
  assert.match(salesDocuments, /Complete or edit draft details/);
  assert.match(salesDocuments, /main_workspace_set_sales_order_addresses/);
  assert.match(salesDocuments, /main_workspace_link_sales_order_quotation/);
  assert.match(salesDocuments, /does not create another order/);
  assert.match(salesDocuments, /\[workspaceId,canHandleChallans\]/);
});

test("invoice lines can reuse saved products and services without overriding tax fields", () => {
  assert.match(invoiceEditor, /const stockItems = loadList\(KEYS\.stock\)/);
  assert.match(invoiceEditor, /const serviceItems = loadList\(KEYS\.services\)/);
  assert.match(invoiceEditor, /selectCatalogItem/);
  assert.match(invoiceEditor, /selectedRate = mismatch \? "" : convert \? convertPrice\(rate \?\? 0, 1, invoice\.invoiceFxRate\) : Number\(rate \?\? 0\)/);
  assert.match(invoiceEditor, /description: record\.name, rate: selectedRate/);
  const picker = read("../../components/invoice/CataloguePicker.jsx");
  assert.match(picker, /Enter item manually/);
  assert.match(picker, /item.barcode/);
  assert.match(picker, /Choose saved product or service/);
  assert.match(invoiceEditor, /variantParentIds/);
  assert.match(invoiceEditor, /invoiceSelectableStock/);
  assert.match(invoiceEditor, /ambiguousProductNames/);
  assert.match(picker, /different SKUs are hidden/);
  assert.doesNotMatch(invoiceEditor, /gstRate:\s*record\.|taxRate:\s*record\./);
});

test("interrupted delivery-challan details can be recovered before dispatch", () => {
  assert.match(salesDocuments, /Complete or edit dispatch details/);
  assert.match(salesDocuments, /main_workspace_set_delivery_challan_dispatch_details/);
  assert.match(salesDocuments, /Save dispatch details/);
  assert.match(salesDocuments, /disabled=\{busy\|\|!String\(c\.delivery_address\|\|""\)\.trim\(\)\}/);
});

test("credit and debit notes export their persisted breakdown and allow draft cancellation", () => {
  assert.match(salesDocuments, /createCreditDebitNotePdfBlob/);
  assert.match(salesDocuments, /downloadNote/);
  assert.match(salesDocuments, /Cancel draft/);
  assert.match(salesDocuments, /main_workspace_create_credit_debit_note_v2/);
  assert.match(notePdf, /documentTitle: title/);
  assert.match(notePdf, /note\.taxable_amount/);
  assert.match(notePdf, /note\.tax_amount/);
  assert.match(notePdf, /Source invoice/);
  assert.match(notePdf, /note tax breakdown is invalid/);
});

test("invoice templates are workspace-backed and protected by invoice permissions", () => {
  assert.match(stores, /templates:\s*\{/);
  assert.match(records, /templates: \["name","tax_rate","display_currency","notes","terms"\]/);
  assert.match(records, /templates: "workspace_invoice_templates"/);
  assert.match(records, /db\.from\(tableName\)/);
  assert.doesNotMatch(records, /db\.from\(table\)/);
  assert.match(templateMigration, /enable row level security/);
  assert.doesNotMatch(templateMigration, /main_workspace_user_can_access_scope/);
  assert.match(templateMigration, /main_workspace_invoice_template_guard/);
  assert.match(templateMigration, /invoice_template_identity_immutable/);
  assert.match(templateMigration, /main_workspace_user_has_permission\(workspace_id,auth\.uid\(\),'invoice\.read'\)/);
  assert.match(templateMigration, /main_workspace_user_has_permission\(workspace_id,auth\.uid\(\),'invoice\.write'\)/);
  assert.match(quickTemplates, /Import to workspace/);
  assert.match(quickTemplates, /persistedRecordId/);
  assert.match(quickTemplates, /clearLegacyList/);
  assert.match(quickTemplates, /Enter a template name/);
});
