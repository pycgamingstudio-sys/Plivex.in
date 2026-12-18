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
  if (!raw || raw.length > 512_000) return json({ error: "Invalid payload size" }, 413);
  const subscriptionId = request.headers.get("x-plivex-subscription-id") || "";
  const suppliedSignature = (request.headers.get("x-plivex-signature") || "").replace(/^sha256=/i, "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/i.test(subscriptionId) || !/^[0-9a-f]{64}$/.test(suppliedSignature)) {
    return json({ error: "Missing webhook authentication headers" }, 401);
  }
  let event: Record<string, unknown>;
  try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  const workspaceId = String(event.workspace_id || "");
  const recordId = String(event.record_id || "");
  const providerCode = String(event.provider_code || "");
  const providerEventId = String(event.provider_event_id || "");
  const status = String(event.status || "");
  const responseMetadata = event.response_metadata && typeof event.response_metadata === "object" && !Array.isArray(event.response_metadata) ? event.response_metadata : {};
  const validationErrors = Array.isArray(event.validation_errors) ? event.validation_errors : [];
  const allowed = ["submitted", "acknowledged", "rejected", "failed"];
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId) || !/^[0-9a-f-]{36}$/i.test(recordId)
    || providerCode.length < 2 || providerCode.length > 80 || !providerEventId || providerEventId.length > 180
    || !allowed.includes(status) || validationErrors.length > 100
    || JSON.stringify(responseMetadata).length > 32_000) {
    return json({ error: "Invalid e-invoice provider event envelope" }, 400);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: subscription, error: subscriptionError } = await admin
    .from("workspace_webhook_subscriptions").select("id")
    .eq("id", subscriptionId).eq("workspace_id", workspaceId).eq("provider_key", "custom")
    .eq("is_active", true).contains("event_types", ["einvoice.provider_result"]).maybeSingle();
  if (subscriptionError) return json({ error: "Subscription lookup failed" }, 503);
  if (!subscription) return json({ error: "E-invoice webhook subscription is not active" }, 401);
  const { data: secret, error: secretError } = await admin.rpc("main_workspace_get_webhook_secret", { p_subscription_id: subscriptionId });
  if (secretError || typeof secret !== "string" || secret.length < 32) return json({ error: "Webhook secret unavailable" }, 503);
  let expected: string;
  try { expected = await hmac(secret, raw); } catch { return json({ error: "Signature verification unavailable" }, 503); }
  if (!equalConstantTime(expected, suppliedSignature)) return json({ error: "Invalid webhook signature" }, 401);

  const payloadHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  const { data: result, error: recordError } = await admin.rpc("service_record_workspace_einvoice_webhook_result", {
    p_workspace_id: workspaceId, p_subscription_id: subscriptionId, p_record_id: recordId,
    p_provider_code: providerCode, p_provider_event_id: providerEventId, p_status: status,
    p_provider_submission_id: typeof event.provider_submission_id === "string" ? event.provider_submission_id : null,
    p_response_metadata: responseMetadata, p_validation_errors: validationErrors,
    p_signed_archive_path: typeof event.signed_archive_path === "string" ? event.signed_archive_path : null,
    p_content_sha256: typeof event.content_sha256 === "string" ? event.content_sha256 : null,
    p_irn: typeof event.irn === "string" ? event.irn : null,
    p_acknowledgement_number: typeof event.acknowledgement_number === "string" ? event.acknowledgement_number : null,
    p_acknowledgement_date: typeof event.acknowledgement_date === "string" ? event.acknowledgement_date : null,
    p_signed_invoice: event.signed_invoice && typeof event.signed_invoice === "object" && !Array.isArray(event.signed_invoice) ? event.signed_invoice : null,
    p_signed_qr_code: typeof event.signed_qr_code === "string" ? event.signed_qr_code : null,
    p_payload_sha256: payloadHash,
  });
  if (recordError) return json({ error: "Provider result could not be recorded" }, 503);
  if (!result?.ok) return json({ error: result?.reason || "Provider result rejected" }, 422);
  return json({ received: true, duplicate: Boolean(result.duplicate), status: result.status || "duplicate" });
});
