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
  assert.match(create, /subtotalMinor !== amountMinor/);
  assert.match(create, /countryCode === "AE" \? "AED" : currency/);
  assert.match(create, /PADDLE_PRICE_ID_/);
  assert.match(create, /currency, amountMinor, countryCode, planId/);
});

test("Paddle webhook verifies raw-body signatures and activates only completed transactions", async () => {
  const helper = await read("../../../supabase/functions/_shared/paddle.ts");
  const webhook = await read("../../../supabase/functions/paddle-webhook/index.ts");
  const migration = await read("../../../supabase/migrations/20261122190000_paddle_billing.sql");
  assert.match(helper, /HMAC/);
  assert.match(helper, /Paddle-Signature|h1/);
  assert.match(webhook, /verifyPaddleWebhookSignature/);
  assert.match(webhook, /transaction.completed/);
  assert.match(webhook, /apply_paddle_subscription_payment/);
  assert.match(migration, /provider_subscription_id/);
  assert.match(migration, /GRANT EXECUTE.*service_role/s);
});

test("Paddle frontend opens only a server-created HTTPS checkout URL", async () => {
  const client = await read("../../../src/lib/paddle.js");
  const home = await read("../../../src/pages/Home.jsx");
  const pricingModal = await read("../../../src/components/invoice/InvoicePricingModal.jsx");
  const resultPage = await read("../../../src/pages/PaymentResult.jsx");
  assert.match(client, /create-paddle-transaction/);
  assert.match(home, /startPaddleCheckout\(\{ planId: paddlePlanId \}\)/);
  assert.match(home, /activeWorkspaceCountry === "IN"/);
  assert.match(pricingModal, /normalizedCountryCode === "AE" \? "AED" : billingConfig\.currency/);
  assert.match(pricingModal, /Secure checkout via Paddle/);
  assert.match(pricingModal, /billingConfig\?\.paymentEnabled/);
  assert.match(client, /checkoutUrl\.startsWith\("https:\/\/"\)/);
  assert.match(client, /window\.location\.assign/);
  assert.match(client, /VITE_PADDLE_ENV/);
  assert.match(resultPage, /VITE_PADDLE_CLIENT_TOKEN/);
  assert.match(resultPage, /Paddle\.Initialize/);
  assert.match(resultPage, /checkout:\{ settings:\{ successUrl/);
  assert.match(resultPage, /subscriptions.*status/);
});

test("Australian Basic monthly pricing preserves the pre-existing configured minor-unit values", async () => {
  const pricing = await read("../billing/pricing.js");
  const helper = await read("../../../supabase/functions/_shared/paddle.ts");
  assert.match(pricing, /AU: Object\.freeze\(\{ currency: "AUD".*monthly: Object\.freeze\(\{ basic: 799, pro: 1499/);
  assert.ok(helper.includes('AU:{currency:"AUD",paymentEnabled:true,monthly:{basic:799,pro:1499}}'));
});
