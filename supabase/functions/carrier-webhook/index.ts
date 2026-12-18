import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
const equalConstantTime = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
};
const hmac = async (secret: string, raw: string) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
};

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Webhook backend unavailable" }, 503);

  const raw = await request.text();
  if (!raw || raw.length > 128_000) return json({ error: "Invalid payload size" }, 413);
  const subscriptionId = request.headers.get("x-plivex-subscription-id") || "";
  const suppliedSignature = (request.headers.get("x-plivex-signature") || "").replace(/^sha256=/i, "").toLowerCase();
  if (!subscriptionId || !/^[0-9a-f-]{36}$/i.test(subscriptionId) || !/^[0-9a-f]{64}$/.test(suppliedSignature)) {
    return json({ error: "Missing webhook authentication headers" }, 401);
  }

  let event: Record<string, unknown>;
  try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  const workspaceId = String(event.workspace_id || "");
  const providerEventId = String(event.provider_event_id || "");
  const carrierCode = String(event.carrier_code || "");
  const trackingNumber = String(event.tracking_number || "");
  const eventType = String(event.event_type || "");
  const eventAt = String(event.event_at || "");
  const location = String(event.location || "");
  const description = String(event.description || "");
  const allowed = ["picked_up", "in_transit", "out_for_delivery", "delivery_failed", "returned_to_sender", "delivered"];
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId) || !providerEventId || providerEventId.length > 180
    || !carrierCode || carrierCode.length > 40 || !trackingNumber || trackingNumber.length > 120
    || !allowed.includes(eventType) || !Number.isFinite(Date.parse(eventAt))
    || location.length > 160 || description.length > 1000) {
    return json({ error: "Invalid carrier event envelope" }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: subscription, error: subscriptionError } = await admin
    .from("workspace_webhook_subscriptions")
    .select("id,workspace_id,provider_key,event_types,is_active")
    .eq("id", subscriptionId).eq("workspace_id", workspaceId)
    .eq("provider_key", "custom").eq("is_active", true)
    .contains("event_types", ["carrier.tracking_updated"]).maybeSingle();
  if (subscriptionError) return json({ error: "Subscription lookup failed" }, 503);
  if (!subscription) return json({ error: "Carrier webhook subscription is not active" }, 401);

  const { data: secret, error: secretError } = await admin.rpc("main_workspace_get_webhook_secret", { p_subscription_id: subscriptionId });
  if (secretError || typeof secret !== "string" || secret.length < 32) return json({ error: "Webhook secret unavailable" }, 503);
  let expectedSignature: string;
  try { expectedSignature = await hmac(secret, raw); } catch { return json({ error: "Signature verification unavailable" }, 503); }
  if (!equalConstantTime(expectedSignature, suppliedSignature)) return json({ error: "Invalid webhook signature" }, 401);

  const { data: fulfilments, error: fulfilmentError } = await admin
    .from("sales_fulfilments").select("id")
    .eq("workspace_id", workspaceId).eq("carrier_code", carrierCode)
    .eq("tracking_number", trackingNumber).not("status", "in", '("closed","cancelled")').limit(2);
  if (fulfilmentError) return json({ error: "Tracking reference lookup failed" }, 503);
  if (!fulfilments?.length) return json({ error: "Matching fulfilment not found" }, 404);
  if (fulfilments.length !== 1) return json({ error: "Tracking reference is ambiguous; use a unique carrier code and tracking number" }, 409);

  const payloadHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  const { data: result, error: recordError } = await admin.rpc("service_record_carrier_tracking_event", {
    p_workspace_id: workspaceId,
    p_subscription_id: subscriptionId,
    p_fulfilment_id: fulfilments[0].id,
    p_provider_event_id: providerEventId,
    p_carrier_code: carrierCode,
    p_tracking_number: trackingNumber,
    p_event_type: eventType,
    p_event_at: new Date(eventAt).toISOString(),
    p_location: location || null,
    p_description: description || null,
    p_payload_sha256: payloadHash,
  });
  if (recordError) return json({ error: "Carrier event could not be recorded" }, 503);
  if (!result?.ok) return json({ error: result?.reason || "Carrier event rejected" }, 422);
  return json({ received: true, duplicate: Boolean(result.duplicate), event_id: result.event_id || null, delivery_state: result.delivery_state || null });
});
