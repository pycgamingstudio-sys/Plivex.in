import { checkoutQuote, isV2Plan, previousCheckoutEnabled } from "../_shared/plans-v2.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { PADDLE_BILLING, PADDLE_DEFAULT_LOCALE, paddleApi, paddleConfig } from "../_shared/paddle.ts";

import { paddleTransactionAmounts } from "../_shared/paddle-transaction-amounts.mjs";

// Public catalog ID for the verified GBP 4.99 UK Basic monthly price in Paddle live.
const GB_BASIC_MONTHLY_LIVE_PRICE_ID = "pri_01m8t47h1nz42fbadrxc21djqh";

const PLANS = {
  basic_monthly: { name: "Basic Monthly", tier: "basic", period: "month" },
  pro_monthly: { name: "Pro Monthly", tier: "pro", period: "month" },
  basic_yearly: { name: "Basic Yearly", tier: "basic", period: "year" },
  enterprise_yearly: { name: "Pro Yearly", tier: "pro", period: "year" },
} as const;
const allowedOrigins = new Set(["https://plivex.in", "https://www.plivex.in", "https://plivex.netlify.app", "http://localhost:5173"]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://plivex.in",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const isPlanId = (value: unknown): value is keyof typeof PLANS => typeof value === "string" && Object.prototype.hasOwnProperty.call(PLANS, value);
const newOrderId = () => "PLXPAD-" + crypto.randomUUID().replaceAll("-", "").slice(0, 26).toUpperCase();
const normalizePostalCode = (value: unknown) => String(value || "").replace(/\s/g, "").toUpperCase();
const minorUnits = (value: unknown) => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Please sign in before paying." }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Payment service is not configured." }, 503, origin);

  try {
    const authClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) return json({ error: "Session expired. Sign in again." }, 401, origin);
    const body = await req.json().catch(() => ({}));
    const requestedPlanId: string = typeof body?.planId === "string" ? body.planId : "";
    if (!isPlanId(requestedPlanId) && !isV2Plan(requestedPlanId)) return json({ error: "Invalid plan." }, 400, origin);
    const planId = requestedPlanId;

    const { data: profile, error: profileError } = await authClient.from("profiles")
      .select("email,full_name,workspace_id,role,billing_country_code").eq("id", user.id).maybeSingle();
    if (profileError) return json({ error: "Could not load profile." }, 500, origin);
    const { data: savedBillingAddress, error: addressProfileError } = await authClient.from("billing_addresses")
      .select("country_code,first_line,second_line,city,region,postal_code").eq("user_id", user.id).maybeSingle();
    if (addressProfileError) return json({ error: "Could not load your saved billing address." }, 500, origin);
    if (!profile?.workspace_id) return json({ error: "Your account is not linked to a workspace yet." }, 409, origin);
    if (!["admin","owner"].includes(String(profile.role || "").toLowerCase())) return json({ error: "Only the workspace owner or admin can purchase or change a subscription." }, 403, origin);

    const [{ data: business, error: businessError }, { data: workspace, error: workspaceError }] = await Promise.all([
      authClient.from("business_profile").select("country_code,locale_code").eq("workspace_id", profile.workspace_id).maybeSingle(),
      authClient.from("workspace_settings").select("country_code,locale_code,currency_code").eq("workspace_id", profile.workspace_id).maybeSingle(),
    ]);
    if (businessError || workspaceError) {
      console.error("Paddle workspace billing lookup failed", { businessCode: businessError?.code, workspaceCode: workspaceError?.code });
      return json({ error: "Could not verify workspace billing country." }, 500, origin);
    }
    // Keep the exact same canonical source order as the Pricing page.
    const countryCode = String(profile.billing_country_code || workspace?.country_code || business?.country_code || "").trim().toUpperCase();
    if (countryCode === "IN") return json({ error: "India subscriptions use Cashfree. Paddle is reserved for international workspaces." }, 409, origin);
    if (!["US", "GB", "AE", "CA", "AU", "SG"].includes(countryCode)) {
      return json({ error: "International Paddle checkout is only available for non-India workspaces. India uses Cashfree." }, 409, origin);
    }
    const billing = PADDLE_BILLING[countryCode];
    if (!billing) return json({ error: "This workspace country has no billing configuration." }, 409, origin);
    if (!billing.paymentEnabled) return json({ error: "Subscriptions are not enabled for this workspace country yet." }, 409, origin);
    const currency = billing.currency;
    const expectedWorkspaceCurrency = countryCode === "AE" ? "AED" : currency;
    // Billing country is an account-level preference and may differ from the workspace operating currency.
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    if (!await previousCheckoutEnabled(admin,planId)) return json({error:"Refresh pricing to continue.",code:"STALE_CHECKOUT"},409,origin);
    const quote = await checkoutQuote(admin,profile.workspace_id,planId,countryCode,"paddle",Deno.env.get("PADDLE_ENV")==="production");
    if (isV2Plan(planId) && !quote) return json({error:"Check workspace country and plan availability."},409,origin);
    const plan = quote || PLANS[planId as keyof typeof PLANS];
    const priceSecret = `PADDLE_PRICE_ID_${countryCode}_${planId.toUpperCase()}`;
    const priceId = quote ? quote.priceId : Deno.env.get("PADDLE_ENV") === "production" && countryCode === "GB" && planId === "basic_monthly"
      ? GB_BASIC_MONTHLY_LIVE_PRICE_ID
      : Deno.env.get(priceSecret);
    if (!priceId || !/^pri_[a-z0-9]{20,30}$/i.test(priceId)) {
      return json({ error: `Paddle price is not configured for ${countryCode} ${planId}. Add ${priceSecret} in Supabase Edge Function secrets.`, code: "PADDLE_PRICE_NOT_CONFIGURED" }, 503, origin);
    }
    let paddle;
    try { paddle = paddleConfig(); } catch {
      return json({ error: "Paddle is not configured yet. Add PADDLE_API_KEY and PADDLE_ENV in Supabase Edge Function secrets.", code: "PADDLE_NOT_CONFIGURED" }, 503, origin);
    }

    // Resolve the authoritative Paddle catalog price for both monthly and yearly
    // plans. Annual plans previously had no local amount, which made every
    // yearly checkout fail before a transaction could be created.
    const priceResponse = await paddleApi(`/prices/${priceId}`);
    const paddlePrice = priceResponse?.data;
    const amountMinor = minorUnits(paddlePrice?.unit_price?.amount);
    const priceCurrency = String(paddlePrice?.unit_price?.currency_code || "").toUpperCase();
    const priceInterval = String(paddlePrice?.billing_cycle?.interval || "");
    const priceFrequency = Number(paddlePrice?.billing_cycle?.frequency || 0);
    const configuredMonthlyAmount = quote?.amountMinor ?? billing.monthly?.[plan.tier as "basic"|"pro"];
    if (paddlePrice?.status !== "active" || amountMinor === null || amountMinor <= 0
      || priceCurrency !== currency || priceInterval !== plan.period || priceFrequency !== 1
      || (quote && (amountMinor !== quote.amountMinor || priceCurrency !== quote.currency || paddlePrice.tax_mode !== "external" || paddlePrice.custom_data?.plivex_v2 !== countryCode+"_"+planId.slice(3).toUpperCase()))
      || (plan.period === "month" && amountMinor !== configuredMonthlyAmount)) {
      console.warn("Paddle catalog price mismatch", { planId, countryCode, configuredMonthlyAmount, amountMinor, priceCurrency, priceInterval, priceFrequency });
      return json({ error: "This plan’s Paddle price does not match its saved billing configuration. Please contact Plivex support.", code: "PADDLE_CATALOG_PRICE_MISMATCH" }, 409, origin);
    }

    const orderId = newOrderId();

    const email = String(profile.email || user.email || "").trim().toLowerCase();
    if (!email) return json({ error: "Account email is missing." }, 400, origin);
    const localeCode = String(workspace?.locale_code || business?.locale_code || PADDLE_DEFAULT_LOCALE[countryCode] || "en");
    if (!savedBillingAddress || String(savedBillingAddress.country_code || "").toUpperCase() !== countryCode) {
      return json({ error: "Please complete your billing address in Plivex before continuing to Paddle." }, 409, origin);
    }
    const addressPayload = {
      first_line: String(savedBillingAddress.first_line || "").trim(),
      ...(savedBillingAddress.second_line ? { second_line: String(savedBillingAddress.second_line).trim() } : {}),
      city: String(savedBillingAddress.city || "").trim(),
      ...(savedBillingAddress.region ? { region: String(savedBillingAddress.region).trim() } : {}),
      ...(savedBillingAddress.postal_code ? { postal_code: String(savedBillingAddress.postal_code).trim() } : {}),
      country_code: countryCode,
    };
    if (!addressPayload.first_line || !addressPayload.city || (["US","GB","CA","AU","SG"].includes(countryCode) && !addressPayload.postal_code)) {
      return json({ error: "Your saved billing address is incomplete. Please update it in Plivex." }, 409, origin);
    }
    // Reuse the Paddle customer and create/reuse the exact billing address saved in Plivex.
    const customerList = await paddleApi(`/customers?email=${encodeURIComponent(email)}`);
    const existingCustomer = (Array.isArray(customerList?.data) ? customerList.data : [])
      .find((item: any) => String(item?.email || "").toLowerCase() === email && item?.status === "active");
    let paddleCustomerId = String(existingCustomer?.id || "");
    if (!paddleCustomerId) {
      const createdCustomer = await paddleApi("/customers", {
        method: "POST",
        body: JSON.stringify({ email, locale: localeCode.split("-")[0] || "en" }),
      });
      paddleCustomerId = String(createdCustomer?.data?.id || "");
    }
    if (!/^ctm_[a-z0-9]{26}$/i.test(paddleCustomerId)) throw new Error("Paddle customer could not be prepared.");
    const addressList = await paddleApi(`/customers/${paddleCustomerId}/addresses`);
    const matchingAddress = (Array.isArray(addressList?.data) ? addressList.data : [])
      .find((item: any) => item?.status === "active"
        && String(item?.country_code || "").toUpperCase() === countryCode
        && String(item?.first_line || "").trim().toLowerCase() === addressPayload.first_line.toLowerCase()
        && String(item?.second_line || "").trim().toLowerCase() === String(addressPayload.second_line || "").toLowerCase()
        && String(item?.city || "").trim().toLowerCase() === addressPayload.city.toLowerCase()
        && String(item?.region || "").trim().toLowerCase() === String(addressPayload.region || "").toLowerCase()
        && normalizePostalCode(item?.postal_code) === normalizePostalCode(addressPayload.postal_code));
    let paddleAddressId = matchingAddress?.id && /^add_[a-z0-9]{26}$/i.test(String(matchingAddress.id))
      ? String(matchingAddress.id) : "";
    if (!paddleAddressId) {
      const createdAddress = await paddleApi(`/customers/${paddleCustomerId}/addresses`, {
        method: "POST",
        body: JSON.stringify({ description: "Plivex billing address", ...addressPayload }),
      });
      const createdId = String(createdAddress?.data?.id || "");
      if (!/^add_[a-z0-9]{26}$/i.test(createdId)
        || String(createdAddress?.data?.country_code || "").toUpperCase() !== countryCode
        || (addressPayload.postal_code && normalizePostalCode(createdAddress?.data?.postal_code) !== normalizePostalCode(addressPayload.postal_code))) {
        throw new Error("Paddle could not save the billing address.");
      }
      paddleAddressId = createdId;
    }


    const { data: order, error: insertError } = await admin.from("subscriptions").insert({
      user_id: user.id, user_email: email, workspace_id: profile.workspace_id,
      ...(quote ? {plan_version:2,internal_plan_key:quote.tier} : {}),
      plan: planId, plan_id: planId, plan_name: plan.name, tier: plan.tier,
      status: "created", payment_status: "created",
      amount: Math.round(amountMinor / 100), amount_minor_units: amountMinor, amount_major: amountMinor / 100,
      currency, country_code: countryCode, locale_code: localeCode, billing_period: plan.period,
      idempotency_key: orderId, txnid: orderId, gateway: "paddle", provider: "paddle",
    }).select("id").single();
    if (insertError || !order) {
      console.error("Paddle subscription order insert failed", { code: insertError?.code });
      return json({ error: "Could not create the subscription order." }, 500, origin);
    }

    try {
      const appBase = (Deno.env.get("APP_BASE_URL") || paddle.appBase).replace(/\/$/, "");
      const response = await paddleApi("/transactions", {
        method: "POST",
        headers: { "Idempotency-Key": orderId },
        body: JSON.stringify({
          items: [{ price_id: priceId, quantity: 1 }],
          // Lock the transaction to the workspace's configured billing currency.
          // This prevents Paddle's checkout locale from silently converting the
          // selected country price into a different display/transaction currency.
          currency_code: currency,
          customer_id: paddleCustomerId,
          address_id: paddleAddressId,
          collection_mode: "automatic",
          checkout: { url: appBase + "/payment-result?provider=paddle&payment=pending" },
          custom_data: {
            plivex_order_id: orderId,
            plivex_subscription_id: order.id,
            workspace_id: profile.workspace_id,
            user_id: user.id,
            plan_id: planId,
            country_code: countryCode,
            currency_code: currency,
          },
        }),
      });
      const transaction = response?.data;
      const checkoutUrl = transaction?.checkout?.url;
      const amounts = paddleTransactionAmounts(transaction, { priceId, currency, catalogMinor: amountMinor });
      if (typeof checkoutUrl !== "string" || !checkoutUrl.startsWith("https://") || !amounts) {
        throw new Error("Paddle price configuration does not match the billing currency and saved plan price.");
      }
      if (!/^txn_[a-z0-9]{26}$/i.test(String(transaction?.id || "")) || transaction?.status !== "ready"
        || transaction?.customer_id !== paddleCustomerId || transaction?.address_id !== paddleAddressId) {
        throw new Error("Paddle could not prepare checkout with the saved billing address.");
      }
      const { error: updateError } = await admin.from("subscriptions").update({
        txnid: transaction.id,
        amount_minor_units: amounts.subtotal,
        provider_order_status: String(transaction.status || "ready"),
        provider_payment_status: "pending",
      }).eq("id", order.id).eq("status", "created");
      if (updateError) throw new Error("Could not save the Paddle transaction reference.");
      return json({
        ok: true, checkoutUrl, transactionId: transaction.id, environment: paddle.environment,
        currency, amountMinor: amounts.total, countryCode, planId, email, customerId: paddleCustomerId, addressId: paddleAddressId,
      }, 200, origin);
    } catch (error) {
      await admin.from("subscriptions").update({ status: "failed", payment_status: "failed", provider_payment_status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id).eq("status", "created");
      console.error("Paddle transaction creation failed", error instanceof Error ? error.message : "unknown error");
      return json({ error: error instanceof Error ? error.message : "Paddle could not start checkout." }, 502, origin);
    }
  } catch (error) {
    console.error("create-paddle-transaction failed", error instanceof Error ? error.message : "unknown error");
    return json({ error: "Could not start Paddle checkout." }, 500, origin);
  }
});
