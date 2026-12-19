import test from "node:test";
import assert from "node:assert/strict";
import { documentTax, indiaPreview, quoteTaxContext } from "../../lib/documentTax.js";
import { quoteAmounts } from "../../lib/quoteAmounts.js";
import { calculateInvoiceGlobalTax } from "../../../supabase/functions/save-invoice/_shared/tax/invoice-tax-integration.js";
import { validGstin } from "../../../supabase/functions/_shared/gstin.mjs";

for (const [countryCode, currencyCode] of Object.entries({
  IN: "INR", US: "USD", CA: "CAD", GB: "GBP", AU: "AUD", SG: "SGD", AE: "AED",
})) {
  test(countryCode + " commercial sale requires its own confirmation after conversion", () => {
    const profile = {countryCode, currencyCode, registrationStatus:"unregistered"};
    const invoice = { currency: currencyCode, issueDate: "2026-12-19", items: [{ quantity: 2, rate: 20, gstRate: 18 }] };
    const choice = documentTax(invoice, profile);
    assert.equal(choice.taxMode, "no_tax");
    assert.equal(choice.noTaxConfirmed, false);
    assert.equal(documentTax(invoice, {...profile, registrationStatus:"registered", registrationNumber:"saved"}).taxMode, "taxable");
    const confirmed = {...choice, noTaxConfirmed:true};
    assert.deepEqual(quoteTaxContext({...confirmed, resolvedRule:{verified:true}}, countryCode), choice);
    assert.equal(quoteTaxContext(confirmed, "XX"), null);
    if (countryCode === "IN") {
      const preview = indiaPreview(invoice,confirmed);
      assert.equal(preview.items[0].gstRate,0);
      assert.equal(invoice.items[0].gstRate,18);
      assert.equal(preview.documentType,"commercial_invoice");
      assert.equal(preview.taxRate,0);
    } else {
      assert.equal(calculateInvoiceGlobalTax({...invoice,globalTax:choice}, profile).ok,false);
      const result = calculateInvoiceGlobalTax({...invoice,globalTax:confirmed}, profile);
      assert.equal(result.status,"not_applicable");
      assert.equal(result.totalMinor,4000);
      assert.equal(result.taxMinor,0);
    }
  });
}

test("Quotation rounds per line and keeps both discounts and shipping", () => {
  const form = { items: [{quantity:1.5,rate:"10.01", description:"Service"}], pctDiscount:"10", flatDiscount:"1.50", shipping:"3.50" };
  const result = quoteAmounts(form);
  assert.equal(result.subtotal_minor,1502);
  assert.equal(result.discount_minor,300);
  assert.equal(result.total_minor,1552);
  assert.equal(result.tax_minor,0);
  assert.throws(() => quoteAmounts({...form, shipping:"-1"}));
  assert.throws(() => quoteAmounts({...form, flatDiscount:30}));
});
test("Saved GSTIN must pass local checksum", () => {
  assert.equal(validGstin("27AAPFU0939F1ZV"),true);
  assert.equal(validGstin("27AAPFU0939F1ZX"),false);
});
