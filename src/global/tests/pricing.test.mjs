import test from "node:test";
import assert from "node:assert/strict";
import { CASHFREE_CURRENCIES, GLOBAL_BILLING, formatPlanPrice, getBillingForCountry } from "../billing/pricing.js";
import { COUNTRY_REGISTRY } from "../countries/country-registry.js";

test("all seven supported countries have explicit local currencies and prices", () => {
  assert.deepEqual(Object.keys(GLOBAL_BILLING).sort(), ["AE","AU","CA","GB","IN","SG","US"]);
  for (const country of COUNTRY_REGISTRY) {
    const config = GLOBAL_BILLING[country.code];
    assert.ok(config, `Missing billing configuration for ${country.code}`);
    assert.equal(config.currency, country.currencyCode);
    assert.ok(config.monthly.basic > 0 && config.monthly.pro > config.monthly.basic, `Invalid tier pricing for ${country.code}`);
  }
});

test("Cashfree is restricted to INR while international billing is routed separately", () => {
  assert.deepEqual(CASHFREE_CURRENCIES, ["INR"]);
  assert.equal(getBillingForCountry("IN").paymentEnabled, true);
  assert.equal(getBillingForCountry("AE").paymentEnabled, false);
  assert.equal(getBillingForCountry("US").currency, "USD");
});

test("unknown country is not silently converted to India", () => {
  assert.equal(getBillingForCountry("ZZ"), null);
});

test("price formatter uses exact minor-unit amount and currency", () => {
  assert.equal(formatPlanPrice(599, "USD", "en-US"), "$5.99");
  assert.throws(() => formatPlanPrice(-1, "USD"), TypeError);
});


test("Australian Basic monthly plan preserves the pre-existing AUD 7.99 price", () => {
  assert.equal(GLOBAL_BILLING.AU.monthly.basic, 799);
  assert.equal(GLOBAL_BILLING.AU.monthly.pro, 1499);
  assert.equal(formatPlanPrice(GLOBAL_BILLING.AU.monthly.basic, "AUD", "en-AU"), new Intl.NumberFormat("en-AU", { style:"currency", currency:"AUD", maximumFractionDigits:2 }).format(7.99));
});
