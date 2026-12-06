import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function evaluateOwnerControlsAccess({ claims, ownerId, userId }: { claims: Record<string, unknown>; ownerId: string; userId: string }) {
  if (!ownerId || !userId) return { allowed: false, reason: "not_configured" };
  if (userId !== ownerId) return { allowed: false, reason: "owner_mismatch" };
  if (claims?.aal !== "aal2") return { allowed: false, reason: "mfa_required" };
  return { allowed: true, reason: "verified" };
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://plivex.in",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-client-platform, x-client-platform-version, x-client-runtime, x-client-runtime-version, x-client-device-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

function jwtClaims(token: string) {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    console.info("owner-controls-preflight", JSON.stringify({
      origin: req.headers.get("origin") || null,
      requestedMethod: req.headers.get("access-control-request-method") || null,
      requestedHeaders: req.headers.get("access-control-request-headers") || null,
      userAgent: req.headers.get("user-agent") || null
    }));
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== "https://plivex.in") return json({ error: "Origin not allowed" }, 403);

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return json({ authorized: false, error: "Authentication required" }, 401);

  const ownerId = Deno.env.get("OWNER_AUTH_USER_ID");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!ownerId || !supabaseUrl || !anonKey) return json({ authorized: false, error: "Owner controls are not configured" }, 503);

  const claims = jwtClaims(token);
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
    return json({ authorized: false, error: "Invalid authentication token" }, 401);
  }

  const client = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return json({ authorized: false, error: "Authentication token could not be verified" }, 401);

  const access = evaluateOwnerControlsAccess({ claims, ownerId, userId: user.id });
  if (!access.allowed) {
    if (access.reason === "mfa_required") {
      return json({ authorized: false, mfaRequired: true, error: "Complete authenticator verification to continue." });
    }
    return json({ authorized: false, error: "Platform Owner access denied" }, 403);
  }

  let body: { action?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400); }
  if (body.action !== "overview") return json({ error: "Unsupported action" }, 400);

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) {
    return json({
      authorized: true,
      overview: {
        monitoringEnabled: false,
        evidenceConnected: false,
        lastRunAt: null,
        openIncidents: null,
        moduleStatuses: {},
        moduleSummaries: {}
      }
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: overview, error: overviewError } = await admin.rpc("owner_controls_overview");
  if (overviewError || !overview || typeof overview !== "object") {
    return json({
      authorized: true,
      overview: {
        monitoringEnabled: false,
        evidenceConnected: false,
        lastRunAt: null,
        openIncidents: null,
        moduleStatuses: {},
        moduleSummaries: {}
      }
    });
  }

  return json({ authorized: true, overview });
});
