import test from "node:test";
import assert from "node:assert/strict";
import { calculateQuotationMoney } from "../../../supabase/functions/_shared/tax/quotation-tax-math.mjs";
import { calculateIndiaInvoiceLines } from "../../../supabase/functions/_shared/tax/india-invoice-math.mjs";
import { readFileSync } from "node:fs";

const read=(path)=>readFileSync(new URL(path,import.meta.url),"utf8");
const migration=read("../../../supabase/migrations/20261128130000_main_workspace_india_compliance_records.sql");
const baseMigration=read("../../../supabase/migrations/20261128130000_main_workspace_india_compliance_records.sql");
const itemMigration=read("../../../supabase/migrations/20261128130100_persist_invoice_hsn_unit_metadata.sql");
const edge=read("../../../supabase/functions/workspace-india-compliance/index.ts");
const indiaMath=read("../../../supabase/functions/_shared/tax/india-invoice-math.mjs");
const invoiceEdge=read("../../../supabase/functions/save-invoice/index.ts");
const stores=read("../../lib/stores.js");
const panel=read("../../components/workspace/WorkspaceIndiaComplianceRecords.jsx");
const parent=read("../../components/workspace/WorkspaceGSTCompliance.jsx");
const home=read("../../pages/Home.jsx");
const editor=read("../../components/invoice/InvoiceEditor.jsx");
const taxEditor=read("../../components/invoice/GlobalTaxEditor.jsx");

test("India compliance records are workspace scoped and inaccessible to browser roles",()=>{
  for(const table of ["workspace_tds_entries","workspace_einvoice_records","workspace_eway_bill_records","workspace_compliance_provider_connections"]){
    assert.match(migration,new RegExp("create table if not exists public\\."+table));
    assert.match(migration,new RegExp("alter table public\\."+table+" enable row level security"));
  }
  assert.match(migration,/revoke all on public\.workspace_tds_entries,[\s\S]*from public,anon,authenticated/);
  assert.match(migration,/grant all on public\.workspace_tds_entries,[\s\S]*to service_role/);
  assert.match(migration,/audit_workspace_india_compliance_change/);
  assert.match(migration,/after insert or update on public\.workspace_tds_entries/);
  assert.match(edge,/updated_by:user\.id/);
  assert.match(edge,/plivex-helps/);
  assert.match(edge,/plivex-in/);
});

test("TDS records use server-calculated minor-unit amounts and immutable idempotency fingerprints",()=>{
  assert.match(edge,/BigInt\(gross\)\*BigInt\(rate\)/);
  assert.match(edge,/request_fingerprint:fingerprint/);
  assert.match(edge,/financial_year:period\?\.financial_year/);
  assert.match(edge,/quarter:period\?\.quarter/);
  assert.match(edge,/idempotency key was already used for different TDS data/i);
  assert.match(edge,/transitions:Record<string,string\[]>/);
});

test("E-invoice preparation validates GSTIN, invoice lines, HSN/SAC and UQC before marking ready",()=>{
  assert.match(edge,/prepare_einvoice/);
  assert.match(edge,/sellerGstin=seller\.gstin\|\|seller\.tax_registration_number/);
  assert.match(edge,/buyerDetails=buyer\|\|invoice\.invoice_snapshot\?\.client/);
  assert.match(edge,/gstin\(buyerDetails\?\.gstin\)/);
  assert.match(edge,/hsn_sac_code/);
  assert.match(edge,/unit_code/);
  assert.match(edge,/status:errors\.length\?"draft":"ready"/);
  assert.match(edge,/place_of_supply_state:placeOfSupply/);
  assert.match(edge,/supply_type:supplyType/);
});

test("E-way bill preparation requires transport evidence and prevents duplicate active bills",()=>{
  assert.match(edge,/prepare_eway_bill/);
  assert.match(edge,/distance<1\|\|distance>4000/);
  assert.match(edge,/!vehicle\s*&&\s*!transporter/);
  assert.match(edge,/from_gstin:sellerGstin/);
  assert.match(edge,/to_gstin:buyerDetails\?\.gstin/);
  assert.match(edge,/status:errors\.length\?"draft":"ready"/);
  assert.match(edge,/An active e-way bill already exists/);
});

test("Provider setup stores only a Supabase secret-name reference and never accepts a secret value",()=>{
  assert.match(edge,/secret_reference/);
  assert.match(edge,/awaiting_credentials/);
  assert.match(edge,/Do not send the secret value/);
  assert.match(migration,/secret_reference text/);
  assert.doesNotMatch(migration,/api_secret text|secret_value text|access_token text/i);
});

test("Invoice HSN/SAC and UQC fields persist from the Main Workspace invoice editor to the database",()=>{
  assert.match(baseMigration,/add column if not exists hsn_sac_code text/i);
  assert.match(baseMigration,/add column if not exists unit_code text/i);
  assert.match(itemMigration,/invoice_items \(invoice_id, description, quantity, rate, gst_rate, hsn_sac_code, unit_code\)/);
  assert.match(itemMigration,/invoice_snapshot = case when jsonb_typeof\(_data->'invoice_snapshot'\)='object' then _data->'invoice_snapshot' else invoice_snapshot end/);
  assert.match(invoiceEdge,/hsn_sac_code: it\.hsn_sac_code/);
  assert.ok(itemMigration.includes("case when nullif(_it->>'gst_rate','') is null then _rate else (_it->>'gst_rate')::numeric end"));
  assert.match(stores,/hsn_sac_code: str\(i\.hsnSac\)/);
  assert.match(stores,/unit_code: str\(i\.unitCode\) \|\| "OTH"/);
  assert.match(editor,/Unit<select/);
  assert.match(taxEditor,/data-testid="india-place-of-supply"/);
  assert.match(taxEditor,/\["09","Uttar Pradesh"\]/);
  assert.match(invoiceEdge,/\^\(\?:\[0-9\]\{2\}\|\[A-Z\]\{2\}\)\$/);
});

test("India compliance workbench is integrated into the existing GST module and clearly labels external filing as inactive",()=>{
  assert.match(parent,/WorkspaceIndiaComplianceRecords/);
  assert.match(panel,/workspace-india-compliance/);
  assert.match(panel,/not active in this build/);
  assert.match(panel,/TDS deduction record/);
  assert.match(panel,/IRN e-invoice payload/);
  assert.match(panel,/Prepare e-way bill/);
});

test("Compliance UI reuses idempotency keys after ambiguous network outcomes",()=>{
  assert.match(panel,/tdsKey/);
  assert.match(panel,/einvoiceKey/);
  assert.match(panel,/ewayKey/);
  assert.match(panel,/if\(ok\)setTdsKey\(crypto\.randomUUID\(\)\)/);
});

test("E-invoice and e-way bill idempotency keys are fingerprint-bound before retries",()=>{
  assert.match(edge,/EINVOICE_IDEMPOTENCY_LOOKUP_FAILED/);
  assert.match(edge,/EWAY_IDEMPOTENCY_LOOKUP_FAILED/);
  assert.match(edge,/Idempotency key was already used for different e-invoice data/);
  assert.match(edge,/Idempotency key was already used for different e-way bill data/);
  assert.match(edge,/active\.request_fingerprint===fingerprint/);
  assert.match(edge,/created concurrently with different data/);
});


test("Only workspace owners and admins can configure external compliance providers",()=>{
 assert.match(edge,/if\(!\["owner","admin"\]\.includes\(role\)\)/);
 assert.doesNotMatch(edge,/const canManage =/);
});


test("E-invoice payload applies invoice discounts and reconciles GST components before readiness",()=>{
 assert.match(edge,/discount_type,discount,tax_rate/);
 assert.match(edge,/calculateIndiaInvoiceLines\(/);
 assert.match(edge,/invoiceMath\.discountMinor/);
 assert.match(edge,/invoiceMath\.taxableMinor/);
 assert.match(indiaMath,/lineDiscountMinor/);
 assert.match(indiaMath,/tax_rate:\s*Number\(line\.rateBps\)\s*\/\s*100/);
 assert.match(indiaMath,/tax_amount:\s*asSafeMinor\(tax,/);
 assert.match(edge,/Stored CGST, SGST and IGST do not reconcile/);
 assert.match(edge,/Intra-state invoices must use matching CGST and SGST/);
 assert.match(edge,/Inter-state invoices must use IGST/);
 assert.match(edge,/Supply type does not match the seller GSTIN state and place of supply/);
});


test("E-invoice and e-way bill payloads share exact paise arithmetic and reconcile invoice discounts",()=>{
 assert.equal((edge.match(/calculateIndiaInvoiceLines\(/g)||[]).length,2);
 assert.match(edge,/lineTaxMinor-Math\.round\(totalTax\*100\)/);
 assert.match(edge,/lineTaxMinor-Math\.round\(invoiceTax\*100\)/);
 assert.match(edge,/valid unit code is required for the e-way bill/);
 assert.match(edge,/select\("description,quantity,rate,gst_rate,hsn_sac_code,unit_code"\)/);
 assert.match(edge,/discountType:invoice\.discount_type,\s*discount:invoice\.discount\?\?0/);
});

test("India invoice math allocates flat discounts exactly and preserves zero-rated lines",()=>{
 const result=calculateIndiaInvoiceLines({
  items:[
   {description:"Taxable",quantity:1,rate:100,gst_rate:18,hsn_sac_code:"9983",unit_code:"OTH"},
   {description:"Zero rated",quantity:1,rate:100,gst_rate:0,hsn_sac_code:"9983",unit_code:"OTH"},
  ],
  invoiceSubtotal:"200.00",discountType:"flat",discount:"20.00",invoiceTaxRate:"18.00",
 });
 assert.equal(result.subtotalMinor,20000);
 assert.equal(result.discountMinor,2000);
 assert.equal(result.taxableMinor,18000);
 assert.equal(result.computedLineSubtotalMinor,20000);
 assert.equal(result.lineTaxableMinor,18000);
 assert.equal(result.lineTaxMinor,1620);
 assert.deepEqual(result.lines.map(x=>x.discount_amount),[10,10]);
 assert.deepEqual(result.lines.map(x=>x.tax_rate),[18,0]);
 assert.deepEqual(result.lines.map(x=>x.tax_amount),[16.2,0]);
 const remainder=calculateIndiaInvoiceLines({
  items:[1,2,3].map(n=>({description:"Line "+n,quantity:1,rate:100,gst_rate:0})),
  invoiceSubtotal:300,discountType:"flat",discount:1,invoiceTaxRate:18,
 });
 assert.deepEqual(remainder.lines.map(x=>x.discount_amount),[0.34,0.33,0.33]);
 assert.equal(remainder.lines.reduce((sum,x)=>sum+x.discount_amount,0),1);
 const rounded=calculateIndiaInvoiceLines({
  items:[
   {description:"Fraction A",quantity:1,rate:"0.005",gst_rate:0},
   {description:"Fraction B",quantity:1,rate:"0.005",gst_rate:0},
   {description:"Zero value",quantity:1,rate:0,gst_rate:0},
  ],
  invoiceSubtotal:"0.01",discountType:"flat",discount:0,invoiceTaxRate:18,
 });
 assert.equal(rounded.computedLineSubtotalMinor,1);
 assert.equal(rounded.lineTaxableMinor,1);
 assert.deepEqual(rounded.lines.map(x=>x.taxable_value),[0.01,0,0]);
});

test("India invoice math handles percentage discounts, fractional quantities and rejects invalid precision",()=>{
 const result=calculateIndiaInvoiceLines({
  items:[{description:"Fractional",quantity:"0.3333",rate:"12.345600",gst_rate:"5.00"}],
  invoiceSubtotal:"4.11",discountType:"percent",discount:"10.00",invoiceTaxRate:"18.00",
 });
 assert.equal(result.subtotalMinor,411);
 assert.equal(result.discountMinor,41);
 assert.equal(result.taxableMinor,370);
 assert.equal(result.lines[0].tax_rate,5);
 assert.equal(result.lineTaxMinor,19);
 assert.throws(()=>calculateIndiaInvoiceLines({
  items:[{quantity:"0.00001",rate:100,gst_rate:18}],
  invoiceSubtotal:1,discountType:"flat",discount:0,invoiceTaxRate:18,
 }),/invalid_invoice_quantity/);
 assert.throws(()=>calculateIndiaInvoiceLines({
  items:[{quantity:1,rate:100,gst_rate:18}],
  invoiceSubtotal:100,discountType:"flat",discount:101,invoiceTaxRate:18,
 }),/invoice_discount_exceeds_subtotal/);
});


test("Main Workspace quotation tax Edge Function keeps its Deno entrypoint syntactically valid and validates money/date inputs",()=>{
 const quotationTax=read("../../../supabase/functions/workspace-quotation-tax/index.ts");
 assert.match(quotationTax,/return json\(\{error:`Quotation line \$\{index\+1\} has invalid values`\},400,origin\)/);
 assert.equal(quotationTax.includes("\\`"),false);
 assert.equal(quotationTax.includes("\\${"),false);
 assert.match(quotationTax,/const validDate=/);
 assert.match(quotationTax,/const safeMinor=/);
 assert.match(quotationTax,/calculateQuotationMoney\(/);
 assert.match(quotationTax,/currencyCode\)/);
 assert.match(quotationTax,/resolveSupabaseTaxRule\(admin/);
});


test("Quotation money uses exact BigInt minor-unit arithmetic for large values and fractional quantities",()=>{
 const result=calculateQuotationMoney({
  items:[{quantity:0.3333,unit_price_minor:9000000000000000}],
  discountMinor:0,shippingMinor:0,components:[{rateBps:1800}],
 });
 assert.deepEqual(result,{
  subtotalMinor:2999700000000000,
  taxableMinor:2999700000000000,
  taxMinor:539946000000000,
  shippingMinor:0,
  totalMinor:3539646000000000,
  totalRateBps:1800,
 });
});

test("Quotation money rounds half-up in minor units and rejects overflow or excessive discounts",()=>{
 assert.equal(calculateQuotationMoney({
  items:[{quantity:1,unit_price_minor:1}],discountMinor:0,shippingMinor:0,components:[{rateBps:5000}],
 }).taxMinor,1);
 assert.throws(()=>calculateQuotationMoney({
  items:[{quantity:1,unit_price_minor:9000000000000000}],discountMinor:0,shippingMinor:0,components:[{rateBps:1}],
 }),/quotation_total_exceeds_limit/);
 assert.throws(()=>calculateQuotationMoney({
  items:[{quantity:1,unit_price_minor:100}],discountMinor:101,shippingMinor:0,components:[],
 }),/quotation_discount_exceeds_subtotal/);
});


test("India TDS API validates filing details and scopes the review export to the authenticated workspace",()=>{
 assert.match(edge,/tdsFilingDetails\(/);
 assert.match(edge,/if\(!filing && !existing\)/);
 assert.match(edge,/export_tds_review[\s\S]*?\.eq\("workspace_id",workspaceId\)\.eq\("financial_year",year\)\.eq\("quarter",quarter\)/);
});
