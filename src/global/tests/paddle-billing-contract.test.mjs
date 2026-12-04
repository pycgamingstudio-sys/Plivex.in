import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Paddle international checkout is isolated from India Cashfree and uses per-country price IDs", async () => {
  const create = await read("../../../supabase/functions/create-paddle-transaction/index.ts");
  assert.match(create, /PADDLE_PRICE_ID_/);
  assert.match(create, /PADDLE_API_KEY/);
  assert.match(create, /PADDLE_ENV/);
  assert.match(create, /countryCode === "IN"/);
  assert.match(create, /transaction\?\.currency_code !== currency/);
  assert.match(create, /billing_country_code/);
  assert.match(create, /customer_id: paddleCustomerId/);
  assert.match(create, /POST/);
  assert.match(create, /customers\/\$\{paddleCustomerId\}\/addresses/);
  assert.match(create, /address_id: paddleAddressId/);
  assert.match(create, /savedBillingAddress/);
  assert.match(create, /address_id: paddleAddressId/);
  assert.match(create, /customers\/.*addresses/);
  assert.match(create, /subtotalMinor !== amountMinor/);
  assert.match(create, /countryCode === "AE" \? "AED" : currency/);
  assert.match(create, /payment-result\?provider=paddle&payment=pending/);
});

test("Paddle webhook verifies raw-body signatures and activates only completed transactions", async () => {
  const helper = await read("../../../supabase/functions/_shared/paddle.ts");
  const webhook = await read("../../../supabase/functions/paddle-webhook/index.ts");
  const migration = await read("../../../supabase/migrations/20261122190000_paddle_billing.sql");
  const billingCountryMigration = await read("../../../supabase/migrations/20261204000000_persistent_billing_country.sql");
  assert.match(helper, /HMAC/);
  assert.match(helper, /h1/);
  assert.match(helper, /MAX_WEBHOOK_CLOCK_SKEW_MS = 5/);
  assert.doesNotMatch(helper, /> 5000/);
  assert.match(webhook, /verifyPaddleWebhookSignature/);
  assert.match(webhook, /transaction.completed/);
  assert.match(webhook, /apply_paddle_subscription_payment/);
  assert.match(migration, /provider_subscription_id/);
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
  assert.match(client, /customerId: data\.customerId/);
  assert.match(client, /window\.location\.assign/);
  assert.doesNotMatch(client, /VITE_PADDLE_CLIENT_TOKEN/);
  assert.match(resultPage, /subscriptions/);
  assert.match(resultPage, /setInterval/);
  assert.match(resultPage, /Check payment status/);
  assert.match(resultPage, /if \(!paddleTransactionId \|\| paddleOpened\.current\)/);
  assert.match(resultPage, /isPaddleCheckoutEntry/);
  assert.match(resultPage, /Opening secure checkout/);
  assert.match(resultPage, /No payment has been made yet/);
  assert.match(resultPage, /isPaddleCheckoutEntry\) return undefined/);
  assert.match(resultPage, /successUrl.*txnid=/s);
  assert.match(resultPage, /if \(!paddleTransactionId \|\| paddleOpened\.current\)/);
  assert.match(resultPage, /successUrl.*txnid=/s);
  assert.match(resultPage, /Paddle\.Initialize/);
  assert.match(resultPage, /let checkoutCustomer = null/);
  assert.match(resultPage, /checkoutCustomer = customer \|\| null/);
  assert.match(resultPage, /Paddle\.Checkout\.updateCheckout\(\{ customer: checkoutCustomer \}\)/);
  assert.match(resultPage, /paddleCustomerId/);
  assert.match(resultPage, /event\?\.name === "checkout\.loaded"/);
  assert.match(resultPage, /Paddle checkout error/);
  assert.match(resultPage, /source\.detail/);
  assert.match(resultPage, /source\.errors/);
  assert.match(resultPage, /source\.documentation_url/);
  assert.match(resultPage, /source\.meta\?\.request_id/);
  assert.match(resultPage, /checkout\.warning/);
  assert.match(resultPage, /checkout\.payment\.error/);
  assert.match(resultPage, /Paddle.js event mein provide nahi hua/);
  assert.match(resultPage, /checkout_url_domain_not_approved/);
  assert.match(resultPage, /no_payment_methods_available/);
  assert.match(resultPage, /successUrlHost/);
  assert.match(resultPage, /paddleEnvironment/);
  assert.match(resultPage, /missing_client_token/);
  assert.match(resultPage, /paddle_js_load_failed/);
  assert.doesNotMatch(resultPage, /httpStatus === 403/);
});

test("Paddle return screen uses the Plivex light purple brand palette", async () => {
  const resultPage = await read("../../../src/pages/PaymentResult.jsx");
  assert.match(resultPage, /#6D28D9/);
  assert.match(resultPage, /#F8F7FC/);
  assert.match(resultPage, /PLIVEX/);
});

test("Australian Basic monthly pricing preserves the configured minor-unit values", async () => {
  const pricing = await read("../billing/pricing.js");
  const helper = await read("../../../supabase/functions/_shared/paddle.ts");
  assert.match(pricing, /AU: Object\.freeze\(\{ currency: "AUD".*monthly: Object\.freeze\(\{ basic: 799, pro: 1499/);
  assert.ok(helper.includes('AU:{currency:"AUD",paymentEnabled:true,monthly:{basic:799,pro:1499}}'));
});
