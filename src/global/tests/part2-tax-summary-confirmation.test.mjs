import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const home = read("../../pages/Home.jsx");
const taxEditor = read("../../components/invoice/GlobalTaxEditor.jsx");
const invoiceEditor = read("../../components/invoice/InvoiceEditor.jsx");
const saveEdge = read("../../../supabase/functions/save-invoice/index.ts");
const quotationModal = read("../../components/dashboard/sales/QuotationModal.jsx");
const quotationEdge = read("../../../supabase/functions/workspace-quotation-tax/index.ts");
const quotationMigration = read("../../../supabase/migrations/20261216000100_main_workspace_quotation_tax_confirmation.sql");
const stores = read("../../lib/stores.js");
const records = read("../../../supabase/functions/workspace-records/index.ts");
const sales = read("../../components/dashboard/SalesTab.jsx");
const quotationPdf = read("../../lib/quotationPdf.js");

test("invoice Tax Summary Confirm is the only action that initiates final issuance", () => {
  assert.match(taxEditor, /button-confirm-tax-summary-issue/);
  assert.match(taxEditor, /Calculate Tax Summary/);
  assert.match(taxEditor, /Confirm Tax Summary & Issue Invoice/);
  assert.match(invoiceEditor, /onConfirmTaxSummary/);
  assert.match(home, /const resolveTaxSummary = async/);
  assert.match(home, /recordInvoice\(\{ issueInvoice: false, refreshTax: true \}\)/);
  assert.match(home, /taxPreviewReady/);
  assert.match(home, /const confirmTaxSummary = async/);
  assert.match(home, /recordInvoice\(\{ issueInvoice: true \}\)/);
  assert.match(home, /documentStatus: "issued"/);
  assert.match(home, /invoice\.documentStatus === "issued"/);
  assert.doesNotMatch(home, /issueInvoice: isGlobalWorkspace && globalTaxCalculation\?\.ok === true/);
  assert.match(saveEdge, /save_and_issue_tax_invoice/);
  assert.match(saveEdge, /issue_idempotency_key/);
  assert.match(stores, /forceRefresh/);
});

test("quotation confirmation re-resolves tax and persists a server-owned snapshot", () => {
  assert.match(quotationModal, /action:"confirm"/);
  assert.match(quotationModal, /Confirm Tax Summary & Save Quotation/);
  assert.match(quotationModal, /confirmationRef\.current\.key/);
  assert.match(quotationEdge, /authClient\.from\("quotations"\)\.insert\(values\)/);
  assert.match(quotationEdge, /confirmationFingerprint/);
  assert.match(quotationEdge, /tax_confirmation_key/);
  assert.match(quotationEdge, /!\["admin","manager","employee"\]\.includes\(role\)/);
  assert.doesNotMatch(quotationEdge, /admin\.from\("quotations"\)/);
  assert.doesNotMatch(quotationEdge, /"accountant"/);
  assert.match(quotationEdge, /taxEstimate=\{rule:taxSnapshot/);
  assert.match(quotationMigration, /quotations_workspace_tax_confirmation_key_uq/);
  assert.match(quotationMigration, /add column if not exists client_email text/);
  assert.match(quotationMigration, /add column if not exists tax_confirmation_key uuid/);
  assert.match(records, /client_email/);
  assert.match(stores, /taxContext: r\.tax_estimate\?\.taxContext/);
  assert.match(sales, /saveList\(KEYS\.quotations, next, \{ sync: false \}\)/);
  assert.match(quotationPdf, /estimate\?\.rule\?\.disclosure/);
  assert.match(quotationPdf, /estimate \? estimate\.totalMinor \/ 100/);
  assert.match(quotationPdf, /estimate \? estimate\.discountMinor \/ 100/);
});

test("quotation Tax Summary confirmation never creates or issues an invoice", () => {
  assert.doesNotMatch(quotationEdge, /save_and_issue_tax_invoice|save_and_issue_commercial_invoice/);
  assert.match(quotationEdge, /return json\(\{ok:true,duplicate:false,quotation\}/);
  assert.match(quotationEdge, /status:"sent"/);
});
