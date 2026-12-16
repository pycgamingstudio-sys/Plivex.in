import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("server tax resolver accepts real ISO dates and fractional provincial components", async () => {
  const source = await read("../../../supabase/functions/_shared/tax/supabase-tax-rule-resolver.ts");
  const slash = String.fromCharCode(92);
  assert.ok(source.includes("/^" + slash + "d{4}-" + slash + "d{2}-" + slash + "d{2}$/"));
  assert.ok(!source.includes("/^" + slash + slash + "d{4}-" + slash + slash + "d{2}-" + slash + slash + "d{2}$/"));
  assert.match(source, /Number\.isFinite\(c\.rateBps\)/);
});

test("Global invoice draft tax supports all seven workspace countries and safe no-tax totals", async () => {
  const source = await read("../../../supabase/functions/global-invoices/index.ts");
  assert.match(source, /\["IN","US","GB","AE","CA","AU","SG"\]/);
  assert.match(source, /let taxableMinor = lineTotals\.taxableMinor/);
  assert.match(source, /calculateInvoiceTaxMinor/);
  const math = await read("../../../supabase/functions/_shared/tax/quotation-tax-math.mjs");
  assert.match(math, /taxMinor = grossMinor - netMinor/);
  assert.match(source, /tax\.india_supply_type/);
});

test("India drafts remain saveable but tax invoice issuance requires verified GST rules", async () => {
  const source = await read("../../../supabase/functions/save-invoice/index.ts");
  assert.match(source, /status:"needs_review"/);
  assert.match(source, /indiaTaxRuleMode !== "verified"/);
  assert.match(source, /TAX_RULE_DRAFT_ONLY/);
  assert.match(source, /TAX_RULE_UNVERIFIED/);
  assert.match(source, /GST_RULE_RATE_MISMATCH/);
  assert.match(source, /can_save_as_draft: true/);
  assert.match(source, /data\.is_draft = body\?\.issue_invoice === true \? false : true/);
});

test("India invoice editor exposes same-state and inter-state GST calculation mode", async () => {
  const editor = await read("../../components/invoice/GlobalTaxEditor.jsx");
  const panel = await read("../../components/global/GlobalInvoicesPanel.jsx");
  assert.match(editor, /Same state · CGST \+ SGST/);
  assert.match(editor, /Different state · IGST/);
  assert.match(panel, /india_supply_type:taxContext\.indiaSupplyType/);
});

test("quotations keep workspace-country routing and explicit draft_test warning", async () => {
  const source = await read("../../../supabase/functions/global-quotations/index.ts");
  assert.match(source, /resolveSupabaseTaxRule/);
  assert.match(source, /\["IN","US","GB","AE","CA","AU","SG"\]/);
  assert.match(source, /Draft-test rule; not published for production tax invoice issuance/);
});

test("invoice and quotation handlers share exact integer-minor-unit tax arithmetic", async () => {
  const [invoice, quotation, math] = await Promise.all([
    read("../../../supabase/functions/global-invoices/index.ts"),
    read("../../../supabase/functions/global-quotations/index.ts"),
    read("../../../supabase/functions/_shared/tax/quotation-tax-math.mjs"),
  ]);
  assert.match(invoice, /calculateInvoiceLineTotalsMinor\(items\)/);
  assert.match(invoice, /calculateInvoiceTaxMinor\(/);
  assert.match(quotation, /calculateInvoiceLineTotalsMinor\(quotationItems\)/);
  assert.match(quotation, /calculateInvoiceTaxMinor\(/);
  assert.match(math, /BigInt\(unitPriceMinor\) \* quantityScaled/);
  assert.match(math, /roundHalfUp\(grossMinor \* RATE_SCALE/);
  assert.doesNotMatch(invoice, /Math\.floor\(\(taxableMinor\*component\.rateBps\+5000\)\/10000\)/);
  assert.doesNotMatch(quotation, /Math\.floor\(\(taxable\*component\.rateBps\+5000\)\/10000\)/);
});

test("invoice validates all line totals and discounts before creating a draft", async () => {
  const invoice = await read("../../../supabase/functions/global-invoices/index.ts");
  const validation = invoice.indexOf("const lineTotals = calculateInvoiceLineTotalsMinor(items);");
  const createRpc = invoice.indexOf("await auth.admin.rpc(rpcName");
  assert.ok(validation >= 0 && createRpc > validation);
});

test("legacy GST_18 default is never sent as a non-India database tax code", async () => {
  const panel = await read("../../components/global/GlobalInvoicesPanel.jsx");
  assert.equal((panel.match(/tax_code:\s*countryCode\s*===\s*"IN"/g) || []).length, 2);
});

test("quotations send the selected non-India tax treatment to the server resolver", async () => {
  const panel = await read("../../components/global/GlobalQuotationsPanel.jsx");
  assert.match(panel, /tax_treatment: form\.tax_treatment \|\| "standard"/);
  assert.match(panel, /\["GB","AE","AU","SG"\]\.includes\(countryCode\)/);
  assert.doesNotMatch(panel, /tax_treatment: countryCode === "IN" \? form\.tax_treatment : null/);
});

test("invoice tax editor exposes only categories backed by the versioned country rule registry", async () => {
  const editor = await read("../../components/invoice/GlobalTaxEditor.jsx");
  assert.match(editor, /GB_REDUCED_DOMESTIC_FUEL_POWER/);
  assert.match(editor, /GB_ZERO_RATED_BOOKS_PRINTED_MATTER/);
  assert.match(editor, /GB_EXEMPT_ELIGIBLE_BODY_EDUCATION/);
  assert.match(editor, /AE_ZERO_RATED_EXPORTS/);
  assert.match(editor, /AE_EXEMPT_FINANCIAL_SERVICES/);
  assert.match(editor, /AU_GST_FREE_BASIC_FOOD/);
  assert.match(editor, /AU_INPUT_TAXED_FINANCIAL_SERVICES/);
  assert.match(editor, /SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES/);
  assert.match(editor, /SG_EXEMPT_FINANCIAL_SERVICES/);
  assert.match(editor, /SG_OUT_OF_SCOPE_OVERSEAS_TO_OVERSEAS_GOODS/);
  assert.match(editor, /GB_REVERSE_CHARGE_CONSTRUCTION_STANDARD/);
  assert.match(editor, /AE_REVERSE_CHARGE_PRECIOUS_METALS_STONES/);
  assert.match(editor, /recipientVatRegisteredConfirmed/);
  assert.match(editor, /recipientDeclarationReceived/);
  assert.match(editor, /recipientAccountingRequired/);
  assert.doesNotMatch(editor, /CA_ZERO_RATED_BASIC_GROCERIES/);
});

test("quotation UI requires an exact database-backed category for non-standard tax", async () => {
  const panel = await read("../../components/global/GlobalQuotationsPanel.jsx");
  assert.match(panel, /tax_category: form\.tax_category \|\| "standard-rated"/);
  assert.match(panel, /Exact tax category/);
  assert.match(panel, /GB_ZERO_RATED_CHILDRENS_CLOTHING/);
  assert.match(panel, /AE_ZERO_RATED_EXPORTS/);
  assert.match(panel, /AU_GST_FREE_BASIC_FOOD/);
  assert.match(panel, /SG_ZERO_RATED_EXPORTS_INTERNATIONAL_SERVICES/);
});

test("invoice and quotation server handlers pass the selected tax category into the resolver", async () => {
  const [invoice, quotation] = await Promise.all([
    read("../../../supabase/functions/global-invoices/index.ts"),
    read("../../../supabase/functions/global-quotations/index.ts"),
  ]);
  assert.match(invoice, /taxCategoryId:typeof tax\.tax_category === "string"/);
  assert.match(quotation, /taxCategoryId:typeof body\.tax_category === "string"/);
  assert.match(invoice, /taxCategoryId:resolved\.rule\.taxCategoryId/);
  assert.match(quotation, /taxCategoryId:resolved\.rule\.taxCategoryId/);
});

test("main quotation requires explicit product treatment and shipping taxability", async () => {
  const modal = await read("../../components/dashboard/sales/QuotationModal.jsx");
  assert.match(modal, /tax_treatment_confirmed/);
  assert.match(modal, /shipping_taxability_confirmed/);
  assert.match(modal, /taxTreatmentConfirmed/);
  assert.match(modal, /shippingTaxable/);
  assert.match(modal, /Standard sales-tax treatment confirmed/);
  assert.match(modal, /!taxTreatmentConfirmed/);
});
