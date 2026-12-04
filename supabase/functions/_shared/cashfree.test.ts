import { resolvePlan } from "./cashfree.ts";

Deno.test("Historical enterprise_yearly checkout still resolves to India Pro Yearly", () => {
  const plan = resolvePlan("enterprise_yearly", "IN");
  if (!plan.available || plan.plan.id !== "enterprise_yearly" || plan.plan.tier !== "pro" ||
      plan.period !== "year" || plan.currency !== "INR" || plan.amountMinor !== 159900) {
    throw new Error("Historical Pro Yearly checkout mapping changed");
  }
});

Deno.test("Cashfree resolves only published India prices; international checkout is routed to Paddle", () => {
  const inr = resolvePlan("basic_monthly", "IN");
  if (!inr.available || inr.currency !== "INR" || inr.amountMinor !== 19900) throw new Error("India Basic price mismatch");
  const pro = resolvePlan("pro_monthly", "IN");
  if (!pro.available || pro.amountMinor !== 24900) throw new Error("India Pro price mismatch");
  const us = resolvePlan("basic_monthly", "US");
  if (us.available || us.reason !== "use_paddle_for_international") throw new Error("US must use Paddle, not Cashfree");
  const gb = resolvePlan("pro_monthly", "GB");
  if (gb.available || gb.reason !== "use_paddle_for_international") throw new Error("GB must use Paddle, not Cashfree");
});

Deno.test("Cashfree currency and billing-period restrictions fail closed", () => {
  const uae = resolvePlan("basic_monthly", "AE");
  if (uae.available || uae.reason !== "use_paddle_for_international") throw new Error("UAE must use the international provider, not Cashfree");
  const globalYearly = resolvePlan("basic_yearly", "US");
  if (globalYearly.available) throw new Error("Global yearly billing must remain disabled until priced");
  const unknown = resolvePlan("basic_monthly", "ZZ");
  if (unknown.available) throw new Error("Unknown country must not fall back to India");
});

Deno.test("published plan price is consistent across accounts in the same country", () => {
  const india = resolvePlan("basic_monthly", "IN");
  const usa = resolvePlan("basic_monthly", "US");
  if (!india.available || india.amountMinor !== 19900 || usa.available)
    throw new Error("Cashfree must use the published India price and reject international checkout");
});


Deno.test("Cashfree webhook HMAC accepts only the exact signed timestamp and raw body", async () => {
  const { verifyWebhookSignature } = await import("./cashfree.ts");
  const secret = "ci-only-cashfree-webhook-secret";
  const timestamp = String(Date.now());
  const raw = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "PLXCF-TEST" } } });
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + raw));
  const signature = btoa(String.fromCharCode(...new Uint8Array(digest)));

  if (!await verifyWebhookSignature(raw, timestamp, signature, secret)) {
    throw new Error("Valid Cashfree webhook signature was rejected");
  }
  if (await verifyWebhookSignature(raw + " ", timestamp, signature, secret)) {
    throw new Error("Modified raw webhook body was accepted");
  }
  if (await verifyWebhookSignature(raw, timestamp + "1", signature, secret)) {
    throw new Error("Modified webhook timestamp was accepted");
  }
  if (await verifyWebhookSignature(raw, timestamp, signature, "wrong-secret")) {
    throw new Error("Wrong webhook secret was accepted");
  }
  if (await verifyWebhookSignature(raw, timestamp, "", secret)) {
    throw new Error("Missing webhook signature was accepted");
  }
});


Deno.test("Cashfree order IDs use the PLXCF prefix and the exact provider-safe format", async () => {
  const { createCashfreeOrderId, isCashfreeOrderId } = await import("./cashfree.ts");
  const id = createCashfreeOrderId(() => "12345678-1234-1234-1234-123456789abc");
  if (id !== "PLXCF-12345678123412341234123456") throw new Error("Unexpected Cashfree order ID");
  if (!isCashfreeOrderId(id)) throw new Error("Generated order ID failed validation");
  for (const invalid of [
    "PLX-12345678123412341234123456",
    "PLXCF-short",
    "PLXCF-1234567812341234123412345678901",
    "PLXCF-1234567812341234123412345!",
    "",
    null,
  ]) {
    if (isCashfreeOrderId(invalid)) throw new Error("Invalid order ID was accepted: " + String(invalid));
  }
});

Deno.test("Cashfree India payment activation preserves INR minor units and RPC identity", async () => {
  const { activatePaidOrder } = await import("./cashfree.ts");
  const received: Record<string, unknown>[] = [];
  const admin = {
    rpc: async (_name: string, args: Record<string, unknown>) => {
      received.push(args);
      return { data: { ok: true, already_applied: false }, error: null };
    },
  };
  const order = {
    id: "00000000-0000-0000-0000-000000000001",
    txnid: "PLXCF-12345678123412341234123456",
    status: "created",
    plan_id: "basic_monthly",
    currency: "INR",
    amount_minor_units: 19900,
  };
  const result = await activatePaidOrder(
    admin,
    order,
    { order_id: order.txnid, order_status: "PAID", order_currency: "INR", order_amount: 199 },
    { payment_status: "SUCCESS", payment_currency: "INR", payment_amount: 199, cf_payment_id: "CI-PAYMENT-1" },
    "cashfree-webhook-test",
  );
  if (!result.ok || result.alreadyApplied) throw new Error("Valid India payment was not accepted");
  const rpcArgs = received[0];
  if (rpcArgs?.p_currency !== "INR" || rpcArgs?.p_amount_minor !== 19900 ||
      rpcArgs?.p_subscription_id !== order.id) {
    throw new Error("India payment RPC arguments changed");
  }

  const legacyIndiaOrder = { ...order, currency: undefined, amount_minor_units: undefined, amount_paise: 19900 };
  const legacyResult = await activatePaidOrder(
    admin,
    legacyIndiaOrder,
    { order_id: order.txnid, order_status: "PAID", order_currency: "INR", order_amount: 199 },
    { payment_status: "SUCCESS", payment_currency: "INR", payment_amount: 199, cf_payment_id: "CI-PAYMENT-LEGACY-INR" },
    "cashfree-legacy-india-test",
  );
  if (!legacyResult.ok || received[1]?.p_currency !== "INR" || received[1]?.p_amount_minor !== 19900) {
    throw new Error("Legacy India amount_paise compatibility was not preserved");
  }
});


Deno.test("Cashfree major-to-minor conversion is exact and rejects malformed values", async () => {
  const { majorToMinorUnits } = await import("./cashfree.ts");
  const valid: Array<[number, number]> = [[199, 19900], [5.99, 599], [0.29, 29], [12.3, 1230]];
  for (const [major, minor] of valid) {
    if (majorToMinorUnits(major) !== minor) throw new Error(`Expected ${major} to convert to ${minor}`);
  }
  for (const invalid of [5.991, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e20, "5.99", null, undefined]) {
    if (majorToMinorUnits(invalid) !== null) throw new Error("Invalid provider amount was accepted: " + String(invalid));
  }
});

Deno.test("Cashfree payment activation requires exact provider order and payment amounts and currencies", async () => {
  const { activatePaidOrder } = await import("./cashfree.ts");
  const order = {
    id: "00000000-0000-0000-0000-000000000002",
    txnid: "PLXCF-12345678123412341234123456",
    status: "created",
    plan_id: "basic_monthly",
    currency: "USD",
    amount_minor_units: 599,
  };
  const providerOrder = { order_id: order.txnid, order_status: "PAID", order_currency: "USD", order_amount: 5.99 };
  const payment = { payment_status: "SUCCESS", payment_currency: "USD", payment_amount: 5.99, cf_payment_id: "CI-PAYMENT-USD" };
  let rpcCalls: number = 0;
  const admin = { rpc: async () => { rpcCalls++; return { data: { ok: true, already_applied: false }, error: null }; } };
  const run = async (po: Record<string, unknown>, pay: Record<string, unknown>) =>
    activatePaidOrder(admin, order, po, pay, "cashfree-amount-validation-test");

  const valid = await run(providerOrder, payment);
  if (!valid.ok || rpcCalls !== 1) throw new Error("Valid two-decimal USD payment was rejected");

  const invalidCases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    ["fractional minor-unit payment", providerOrder, { ...payment, payment_amount: 5.991 }],
    ["missing payment amount", providerOrder, { payment_status: "SUCCESS", payment_currency: "USD", cf_payment_id: "MISSING-AMOUNT" }],
    ["missing payment currency", providerOrder, { ...payment, payment_currency: undefined }],
    ["wrong payment currency", providerOrder, { ...payment, payment_currency: "EUR" }],
    ["wrong order currency", { ...providerOrder, order_currency: "EUR" }, payment],
    ["missing order amount", { ...providerOrder, order_amount: undefined }, payment],
    ["fractional order amount", { ...providerOrder, order_amount: 5.991 }, payment],
    ["amount mismatch", providerOrder, { ...payment, payment_amount: 6.00 }],
    ["invalid numeric amount", providerOrder, { ...payment, payment_amount: Number.NaN }],
    ["negative payment amount", providerOrder, { ...payment, payment_amount: -5.99 }],
  ];
  for (const [label, po, pay] of invalidCases) {
    const result = await run(po, pay);
    if (result.ok) throw new Error(label + " was not rejected before the payment RPC");
  }

  const missingOrderCurrency = await activatePaidOrder(
    admin, { ...order, currency: undefined }, providerOrder, payment,
    "cashfree-missing-order-currency-test",
  );
  if (missingOrderCurrency.ok || rpcCalls !== 1) {
    throw new Error("International order with missing currency must be rejected before the payment RPC");
  }

  const mismatchedSavedCurrency = await activatePaidOrder(
    admin, { ...order, currency: "EUR" }, providerOrder, payment,
    "cashfree-mismatched-saved-currency-test",
  );
  if (mismatchedSavedCurrency.ok || rpcCalls !== 1) {
    throw new Error("International order with mismatched saved currency must be rejected before the payment RPC");
  }
});


Deno.test("Cashfree webhook signature rejects stale and far-future timestamps", async () => {
  const { verifyWebhookSignature, isCashfreeWebhookTimestampFresh, CASHFREE_WEBHOOK_MAX_AGE_MS } = await import("./cashfree.ts");
  const secret = "ci-only-cashfree-webhook-secret";
  const now = Date.now();
  const raw = JSON.stringify({ type: "PAYMENT_PENDING_WEBHOOK", data: {} });
  const sign = async (timestamp: string) => {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + raw));
    return btoa(String.fromCharCode(...new Uint8Array(digest)));
  };
  const fresh = String(now - 60_000);
  if (!isCashfreeWebhookTimestampFresh(fresh, now)) throw new Error("Fresh timestamp was rejected");
  if (!isCashfreeWebhookTimestampFresh(String(Math.floor(now / 1000)), now)) throw new Error("Epoch-seconds timestamp was rejected");
  const stale = String(now - CASHFREE_WEBHOOK_MAX_AGE_MS - 1);
  if (isCashfreeWebhookTimestampFresh(stale, now)) throw new Error("Stale timestamp was accepted");
  const future = String(now + 6 * 60_000);
  if (isCashfreeWebhookTimestampFresh(future, now)) throw new Error("Far-future timestamp was accepted");
  if (await verifyWebhookSignature(raw, stale, await sign(stale), secret, now)) throw new Error("Validly signed stale webhook was accepted");
  if (await verifyWebhookSignature(raw, future, await sign(future), secret, now)) throw new Error("Validly signed far-future webhook was accepted");
});


Deno.test("Cashfree non-success event filters prevent payment-state downgrade", async () => {
  const { cashfreePaymentStatusUpdateFilter } = await import("./cashfree.ts");
  const pending = cashfreePaymentStatusUpdateFilter("pending");
  const failed = cashfreePaymentStatusUpdateFilter("failed");
  if (pending !== "payment_status.is.null,payment_status.in.(created,pending)") {
    throw new Error("PENDING must not overwrite FAILED or SUCCESS");
  }
  if (failed !== "payment_status.is.null,payment_status.in.(created,pending,failed)") {
    throw new Error("FAILED may advance pending but must not overwrite SUCCESS");
  }
});


Deno.test("Cashfree order creation contains no account-specific price override", async () => {
  const source = await Deno.readTextFile(new URL("../create-cashfree-order/index.ts", import.meta.url));
  if (source.includes("amountMinor = countryCode ===")) throw new Error("Account-specific payment pricing must not be used");
  if (!source.includes("const amountMinor=plan.amountMinor;")) throw new Error("Checkout must use the published plan amount");
  if (source.includes("../../../src/global/")) throw new Error("Cashfree deployment bundle must not import repository-root files");
});
