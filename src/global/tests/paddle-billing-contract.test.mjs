import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { paddleTransactionAmounts } from "../../../supabase/functions/_shared/paddle-transaction-amounts.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Paddle international checkout is isolated from India Cashfree and uses per-country price IDs", async () => {
  const create = await read("../../../supabase/functions/create-paddle-transaction/index.ts");
  assert.match(create, /PADDLE_PRICE_ID_/);
  assert.match(create, /PADDLE_API_KEY/);
  assert.match(create, /PADDLE_ENV/);
  assert.match(create, /countryCode === "IN"/);
  assert.match(create, /paddleTransactionAmounts\(transaction, \{ priceId, currency, catalogMinor: amountMinor \}\)/);
  assert.match(create, /billing_country_code/);
  assert.match(create, /customer_id: paddleCustomerId/);
  assert.match(create, /POST/);
  assert.match(create, /customers\/\$\{paddleCustomerId\}\/addresses/);
  assert.match(create, /address_id: paddleAddressId/);
  assert.match(create, /savedBillingAddress/);
  assert.match(create, /transaction\?\.status !== "ready"/);
  assert.match(create, /transaction\?\.address_id !== paddleAddressId/);
  assert.match(create, /normalizePostalCode\(createdAddress\?\.data\?\.postal_code\)/);
  assert.match(create, /address_id: paddleAddressId/);
  assert.match(create, /customers\/.*addresses/);
  assert.match(create, /amount_minor_units: amounts\.subtotal/);
  assert.match(create, /countryCode === "AE" \? "AED" : currency/);
  assert.match(create, /payment-result\?provider=paddle&payment=pending/);
});

test("Paddle webhook verifies raw-body signatures and activates only completed transactions", async () => {
  const helper = await read("../../../supabase/functions/_shared/paddle.ts");
  const webhook = await read("../../../supabase/functions/paddle-webhook/index.ts");
  const migration = await read("../../../supabase/migrations/20261122190000_paddle_billing.sql");
  const reconciliationMigration = await read("../../../supabase/migrations/20261130270000_part3_approval_entitlement_document_versioning.sql");
  const billingCountryMigration = await read("../../../supabase/migrations/20261204000000_persistent_billing_country.sql");
  assert.match(helper, /HMAC/);
  assert.match(helper, /h1/);
  assert.match(helper, /MAX_WEBHOOK_CLOCK_SKEW_MS = 5/);
  assert.doesNotMatch(helper, /> 5000/);
  assert.match(webhook, /verifyPaddleWebhookSignature/);
  assert.match(webhook, /transaction.completed/);
  assert.match(webhook, /apply_paddle_subscription_webhook_event/); 
  assert.match(webhook, /event_id/); 
  assert.match(webhook, /transaction\.payment_failed/);
  assert.match(migration, /provider_subscription_id/); 
  assert.match(reconciliationMigration, /provider_event_created_at/); 
  assert.match(reconciliationMigration, /workspace_subscription_provider_events/);
  assert.match(migration, /GRANT EXECUTE.*service_role/s);
  assert.match(billingCountryMigration, /CREATE TABLE IF NOT EXISTS public\.billing_addresses/);
  assert.match(billingCountryMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(billingCountryMigration, /auth\.uid\(\) = user_id/);
});

test("Paddle hosted checkout returns to Plivex without reopening the checkout", async () => {
  const client = await read("../../../src/lib/paddle.js");
  const home = await read("../../../src/pages/Home.jsx");
  const paywall = await read("../../../src/lib/paywall.jsx");
  const resultPage = await read("../../../src/pages/PaymentResult.jsx");
  assert.match(client, /create-paddle-transaction/);
  assert.match(home, /openPaywall: openCanonicalPaywall/);
  assert.doesNotMatch(home, /InvoicePricingModal|PricingModal|startPaddleCheckout/);
  assert.match(paywall, /startPaddleCheckout\(\{ planId: plan\.id \}\)/);
  assert.match(paywall, /startCashfreeCheckout\(\{ planId: plan\.id \}\)/);
  assert.match(paywall, /Pay with Paddle/);
  assert.match(paywall, /Pay with Cashfree/);
  assert.match(paywall, /What’s your billing country/);
  assert.match(paywall, /billing_country_code/);
  assert.match(paywall, /Your billing address/);
  assert.match(paywall, /billing_addresses/);
  assert.match(paywall, /saveBillingAddressAndContinue/);
  assert.match(paywall, /getCountryFlag/);
  assert.match(paywall, /BILLING_COUNTRY_CODES = \["IN", "US", "GB", "AE", "CA", "AU", "SG"\]/);
  assert.doesNotMatch(paywall, /listSelectableCountries/);
  assert.match(paywall, /payment === "pending"/);
  assert.match(client, /checkoutUrl\.startsWith\("https:\/\/"\)/);
  assert.match(client, /searchParams\.set\("next", window\.location\.pathname\)/);
  assert.match(client, /window\.location\.assign/);
  assert.doesNotMatch(client, /customerId|addressId|sessionStorage/);
  assert.match(resultPage, /subscriptions/);
  assert.match(resultPage, /Check payment status/);
  assert.match(resultPage, /isPaddleCheckoutEntry\) return undefined/);
  assert.match(resultPage, /paddle\.Initialize\(/);
  assert.match(resultPage, /allowLogout: false/);
  assert.match(resultPage, /txnid: paddleTransactionId/);
  assert.match(resultPage, /checkout\.closed" && !completed/);
  assert.match(resultPage, /checkout\.completed"[\s\S]*?completed = true/);
  assert.match(resultPage, /window\.location\.replace\(nextPath\)/);
  assert.match(resultPage, /removeItem\("plivex:pendingDownload"\)/);
  assert.doesNotMatch(resultPage, /Checkout\.open|updateCheckout|countryCode|paddleDiagnostic|paddleNotice/);
});

test("Paddle return screen uses the Plivex Royal Blue brand palette", async () => {
  const resultPage = await read("../../../src/pages/PaymentResult.jsx");
  assert.match(resultPage, /#1749D8/);
  assert.match(resultPage, /#F8F7FC/);
  assert.match(resultPage, /PLIVEX/);
});

test("Australian Basic monthly pricing preserves the configured minor-unit values", async () => {
  const pricing = await read("../billing/pricing.js");
  const helper = await read("../../../supabase/functions/_shared/paddle.ts");
  assert.match(pricing, /AU: Object\.freeze\(\{ currency: "AUD".*monthly: Object\.freeze\(\{ basic: 799, pro: 1499/);
  assert.ok(helper.includes('AU:{currency:"AUD",paymentEnabled:true,monthly:{basic:799,pro:1499}}'));
});

test("UK Basic and Pro retain their tax-inclusive price and save the webhook subtotal", () => {
  for (const [priceId, amount, subtotal, tax] of [["basic", 499, 416, 83], ["pro", 899, 749, 150]]) {
    const transaction = {
      currency_code: "GBP",
      items: [{ quantity: 1, price: { id: priceId, tax_mode: "location",
        unit_price: { amount: String(amount), currency_code: "GBP" } } }],
      details: { totals: { subtotal: String(subtotal), tax: String(tax), total: String(amount), discount: "0" } },
    };
    assert.deepEqual(paddleTransactionAmounts(transaction, { priceId, currency: "GBP", catalogMinor: amount }), { subtotal, total: amount });
    assert.equal(paddleTransactionAmounts(transaction, { priceId: "wrong", currency: "GBP", catalogMinor: amount }), null);
    transaction.details.totals.discount = "1";
    assert.equal(paddleTransactionAmounts(transaction, { priceId, currency: "GBP", catalogMinor: amount }), null);
  }
});

test("tax-exclusive Paddle plans still verify the subtotal against the catalog", () => {
  const transaction = {
    currency_code: "USD",
    items: [{ quantity: 1, price: { id: "pro", tax_mode: "external", unit_price: { amount: "999", currency_code: "USD" } } }],
    details: { totals: { subtotal: "999", tax: "60", total: "1059", discount: "0" } },
  };
  const plan = { priceId: "pro", currency: "USD", catalogMinor: 999 };
  assert.deepEqual(paddleTransactionAmounts(transaction, plan), { subtotal: 999, total: 1059 });
  transaction.details.totals.total = "1058";
  assert.equal(paddleTransactionAmounts(transaction, plan), null);
});

test("Only live UK Basic Monthly uses the verified Paddle catalog ID", async () => {
  const create = await read("../../../supabase/functions/create-paddle-transaction/index.ts");
  assert.match(create, /GB_BASIC_MONTHLY_LIVE_PRICE_ID = "pri_01m8t47h1nz42fbadrxc21djqh"/);
  assert.match(create, /Deno.env.get\("PADDLE_ENV"\) === "production" && countryCode === "GB" && planId === "basic_monthly"\s*\? GB_BASIC_MONTHLY_LIVE_PRICE_ID\s*:\s*Deno.env.get\(priceSecret\)/);
});
