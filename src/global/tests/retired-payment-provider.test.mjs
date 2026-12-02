import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const backend = readFileSync(new URL("../../api/backendClient.js", import.meta.url), "utf8");
const paywall = readFileSync(new URL("../../lib/paywall.jsx", import.meta.url), "utf8");
const createPayU = readFileSync(new URL("../../../supabase/functions/create-payu-order/index.ts", import.meta.url), "utf8");
const verifyPayU = readFileSync(new URL("../../../supabase/functions/verify-payu-payment/source/index.ts", import.meta.url), "utf8");

test("retired PayU checkout cannot be invoked through the frontend function allowlist", () => {
  assert.doesNotMatch(backend, /"create-payu-order"/);
  assert.doesNotMatch(paywall, /create-payu-order|verify-payu-payment/);
  assert.match(paywall, /startCashfreeCheckout/);
});

test("retired PayU server endpoints cannot create or verify payments", () => {
  assert.match(createPayU, /status:\s*410/);
  assert.match(createPayU, /PAYU_RETIRED/);
  assert.match(createPayU, /India subscriptions use Cashfree/);
  assert.match(verifyPayU, /status:\s*410/);
  assert.match(verifyPayU, /PAYU_RETIRED/);
  assert.doesNotMatch(verifyPayU, /reverseHash|PAYU_MERCHANT_SALT|subscriptions.*update/s);
});
