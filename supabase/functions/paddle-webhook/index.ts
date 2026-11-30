import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { verifyPaddleWebhookSignature } from "../_shared/paddle.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const minorUnits = (value: unknown) => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, paddle-signature", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("PADDLE_WEBHOOK_SECRET");
  if (!secret) return json({ error: "Paddle webhook is not configured." }, 503);
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > 1024 * 1024) return json({ error: "Request is too large." }, 413);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > 1024 * 1024) return json({ error: "Request is too large." }, 413);
  const valid = await verifyPaddleWebhookSignature(raw, req.headers.get("Paddle-Signature") || "", secret);
  if (!valid) return json({ error: "Invalid or expired Paddle signature." }, 401);

  let event: any;
  try { event = JSON.parse(raw); } catch { return json({ error: "Invalid webhook JSON." }, 400); }
  const eventType = String(event?.event_type || "");
  const data = event?.data || {};
  const eventId = String(event?.event_id || "").trim();
  const eventCreatedAt = new Date(String(event?.occurred_at || event?.created_at || ""));
  if (!/^[A-Za-z0-9._:-]{1,200}$/.test(eventId) || !Number.isFinite(eventCreatedAt.getTime())) {
    return json({ error: "Paddle event identity or timestamp is missing." }, 422);
  }
  const eventCreatedAtIso = eventCreatedAt.toISOString();
  const payloadHash = await sha256(raw);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Payment service is not configured." }, 503);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  if (eventType === "subscription.canceled") {
    const providerSubscriptionId = String(data?.id || "");
    if (!providerSubscriptionId) return json({ error: "Paddle subscription reference is missing." }, 422);
    const { data: order, error: orderError } = await admin.from("subscriptions").select("id")
      .eq("provider", "paddle").eq("gateway", "paddle").eq("provider_subscription_id", providerSubscriptionId).maybeSingle();
    if (orderError) return json({ error: "Could not locate Paddle subscription." }, 503);
    if (!order) return json({ received: true, ignored: true, reason: "Subscription not found." });
    const { data: applied, error } = await admin.rpc("apply_paddle_subscription_webhook_event", {
      p_event_id: eventId, p_event_type: eventType, p_event_created_at: eventCreatedAtIso,
      p_subscription_id: order.id, p_provider_subscription_id: providerSubscriptionId,
      p_provider_payment_id: null, p_currency: null, p_subtotal_minor: null, p_total_minor: null,
      p_provider_order_status: null, p_provider_payment_status: null, p_payload: event, p_payload_sha256: payloadHash,
    });
    if (error) return json({ error: "Could not reconcile Paddle cancellation." }, 503);
    if (!applied?.ok) return json({ error: "Paddle cancellation was not applied.", reason: applied?.reason }, 409);
    return json({ received: true, processed: !applied.ignored, duplicate: Boolean(applied.already_processed), reason: applied.reason || null });
  }

  if (eventType !== "transaction.completed") return json({ received: true, ignored: true, eventType });
  const localOrderId = String(data?.custom_data?.plivex_order_id || "");
  const providerSubscriptionId = String(data?.subscription_id || "");
  let query = admin.from("subscriptions").select("id,plan_id,billing_period,amount_minor_units,currency,provider_subscription_id")
    .eq("provider", "paddle").eq("gateway", "paddle");
  if (localOrderId) query = query.eq("idempotency_key", localOrderId);
  else if (providerSubscriptionId) query = query.eq("provider_subscription_id", providerSubscriptionId);
  else return json({ received: true, ignored: true, reason: "No Plivex order reference." });
  const { data: order, error: orderError } = await query.maybeSingle();
  if (orderError) return json({ error: "Could not locate Paddle subscription order." }, 503);
  if (!order) return json({ received: true, ignored: true, reason: "Subscription order not found." });

  const currency = String(data?.currency_code || "").toUpperCase();
  const subtotalMinor = minorUnits(data?.details?.totals?.subtotal);
  const totalMinor = minorUnits(data?.details?.totals?.total);
  if (!/^[A-Z]{3}$/.test(currency) || subtotalMinor === null || totalMinor === null || !providerSubscriptionId) {
    return json({ error: "Paddle transaction details are incomplete." }, 422);
  }
  const { data: applied, error: applyError } = await admin.rpc("apply_paddle_subscription_webhook_event", {
    p_event_id: eventId, p_event_type: eventType, p_event_created_at: eventCreatedAtIso,
    p_subscription_id: order.id, p_provider_subscription_id: providerSubscriptionId,
    p_provider_payment_id: String(data.id || ""), p_currency: currency,
    p_subtotal_minor: subtotalMinor, p_total_minor: totalMinor,
    p_provider_order_status: String(data.status || ""), p_provider_payment_status: String(data.status || ""),
    p_payload: event, p_payload_sha256: payloadHash,
  });
  if (applyError) {
    console.error("Paddle payment application failed", { code: applyError.code });
    return json({ error: "Payment activation is temporarily unavailable." }, 503);
  }
  if (!applied?.ok) return json({ error: "Paddle payment did not pass Plivex order validation.", reason: applied?.reason || "payment_not_applied" }, 409);
  return json({ received: true, processed: !applied.ignored, alreadyApplied: Boolean(applied.already_applied || applied.already_processed), ignored: Boolean(applied.ignored), reason: applied.reason || null });
});
