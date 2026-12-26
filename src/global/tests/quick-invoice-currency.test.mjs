import test from "node:test";
import assert from "node:assert/strict";
import { invoiceBaseCurrency } from "../../lib/invoiceCurrencyReady.mjs";

test("new invoice waits for the authenticated country and base, including India", () => {
  for (const [countryCode,currencyCode] of Object.entries({IN:"INR",US:"USD",GB:"GBP",CA:"CAD",AU:"AUD",SG:"SGD",AE:"AED"})) {
    const user = {workspace_id:"test", country_code:countryCode, currency_code:currencyCode};
    const profile = {countryCode,currencyCode};
    assert.equal(invoiceBaseCurrency(user,null),"");
    assert.equal(invoiceBaseCurrency(user,{...profile,currencyCode:" "}),"");
    assert.equal(invoiceBaseCurrency(user,{...profile,loadError:true}),"");
    assert.equal(invoiceBaseCurrency(user,{...profile,countryCode:"XX"}),"");
    assert.equal(invoiceBaseCurrency({...user,currency_code:""},profile),"");
    assert.equal(invoiceBaseCurrency(user,profile),currencyCode);
  }
});
test("never guess a currency from country, pricing or an unrelated draft", () => {
  for (const [countryCode,currencyCode] of [["IN","USD"],["AE","INR"],["ZZ","USD"],["US",""]]) {
    assert.equal(invoiceBaseCurrency({workspace_id:"test",country_code:countryCode,currency_code:currencyCode},{countryCode,currencyCode}),"");
  }
});
