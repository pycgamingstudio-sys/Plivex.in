import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "x-plivex-api-key,content-type", "Access-Control-Allow-Methods": "GET,OPTIONS", ...extra },
  });

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return json({ ok: true });
  if (request.method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405);

  const token = (request.headers.get("x-plivex-api-key") || "").trim();
  if (!token.startsWith("plx_live_") || token.length !== 73) {
    return json({ ok: false, error: "api_key_required" }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ ok: false, error: "service_not_configured" }, 503);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: key, error: keyError } = await admin.from("workspace_inventory_api_keys")
    .select("id,workspace_id,scopes,expires_at,revoked_at")
    .eq("token_hash", await sha256(token)).maybeSingle();
  if (keyError || !key || key.revoked_at || (key.expires_at && new Date(key.expires_at).getTime() <= Date.now())) {
    return json({ ok: false, error: "invalid_or_expired_api_key" }, 401);
  }

  const { data: rate, error: rateError } = await admin.rpc("consume_inventory_api_rate_limit", {
    p_api_key_id: key.id, p_limit: 120,
  });
  if (rateError || rate?.ok !== true) return json({ ok: false, error: "rate_limit_unavailable" }, 503);
  if (rate.allowed !== true) return json({ ok: false, error: "rate_limit_exceeded", retry_after_seconds: 60 }, 429, { "Retry-After": "60" });

  await admin.from("workspace_inventory_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", key.id);

  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  const params = new URL(request.url).searchParams;
  const limit = Math.min(200, Math.max(1, Number.parseInt(params.get("limit") || "50", 10) || 50));
  const cursor = params.get("cursor");
  if (cursor && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor)) {
    return json({ ok: false, error: "invalid_cursor" }, 400);
  }
  const rateHeaders = { "X-RateLimit-Limit": "120", "X-RateLimit-Remaining": String(rate.remaining ?? 0) };

  if (pathname.endsWith("/v1/inventory/stock")) {
    if (!key.scopes?.includes("inventory:read")) return json({ ok: false, error: "scope_required", required_scope: "inventory:read" }, 403);
    let query = admin.from("stock")
      .select("id,name,sku,quantity,unit,price,low_stock,warehouse_id")
      .eq("workspace_id", key.workspace_id)
      .order("id", { ascending: true }).limit(limit + 1);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error) return json({ ok: false, error: "inventory_read_failed" }, 500);
    const rows = data || [];
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return json({ ok: true, version: "v1", data: items, page: { limit, next_cursor: hasMore ? items[items.length - 1].id : null } }, 200, rateHeaders);
  }

  if (pathname.endsWith("/v1/procurement/purchase-orders")) {
    if (!key.scopes?.includes("procurement:read")) return json({ ok: false, error: "scope_required", required_scope: "procurement:read" }, 403);
    let query = admin.from("purchase_orders")
      .select("id,supplier_name,supplier_reference,status,order_date,expected_date,currency_code,created_at,updated_at")
      .eq("workspace_id", key.workspace_id)
      .order("id", { ascending: true }).limit(limit + 1);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error) return json({ ok: false, error: "procurement_read_failed" }, 500);
    const rows = data || [];
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return json({ ok: true, version: "v1", data: items, page: { limit, next_cursor: hasMore ? items[items.length - 1].id : null } }, 200, { "X-RateLimit-Remaining": String(rate.remaining ?? 0) });
  }

  return json({ ok: false, error: "endpoint_not_found", available: ["/v1/inventory/stock", "/v1/procurement/purchase-orders"] }, 404);
});
