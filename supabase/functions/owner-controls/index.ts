import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluateOwnerControlsAccess } from "../_shared/owner-controls-security.mjs";

const allowedOrigins = new Set([
  "https://plivex.in",
  "https://www.plivex.in"
]);

function corsHeadersFor(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-client-platform, x-client-platform-version, x-client-runtime, x-client-runtime-version, x-client-device-id",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function json(body: Record<string, unknown>, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeadersFor(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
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
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeadersFor(origin) });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, null);

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return json({ authorized: false, error: "Authentication required" }, 401, origin);

  const ownerId = Deno.env.get("OWNER_AUTH_USER_ID");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!ownerId || !supabaseUrl || !anonKey) return json({ authorized: false, error: "Owner controls are not configured" }, 503, origin);

  const claims = jwtClaims(token);
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
    return json({ authorized: false, error: "Invalid authentication token" }, 401, origin);
  }

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return json({ authorized: false, error: "Authentication token could not be verified" }, 401, origin);

  const access = evaluateOwnerControlsAccess({ claims, ownerId, userId: user.id });
  if (!access.allowed) {
    if (access.reason === "mfa_required") {
      return json({ authorized: false, mfaRequired: true, error: "Complete authenticator verification to continue." }, 200, origin);
    }
    return json({ authorized: false, error: "Platform Owner access denied" }, 403, origin);
  }

  let body: { action?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400, origin); }
  if (body.action !== "overview") return json({ error: "Unsupported action" }, 400, origin);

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
    }, 200, origin);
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
    }, 200, origin);
  }

  const { data: agtiOverview, error: agtiError } = await admin.rpc("agti_get_source_watch_overview");
  const moduleStatuses = { ...(overview.moduleStatuses || {}) };
  const moduleSummaries = { ...(overview.moduleSummaries || {}) };
  if (agtiError || !agtiOverview) {
    moduleStatuses["Autonomous Global Tax Intelligence (AGTI)"] = "Unavailable";
    moduleSummaries["Autonomous Global Tax Intelligence (AGTI)"] = "AGTI evidence could not be loaded from the private source-watch store.";
  } else {
    moduleStatuses["Autonomous Global Tax Intelligence (AGTI)"] = agtiOverview.status || "Untested";
    moduleSummaries["Autonomous Global Tax Intelligence (AGTI)"] = agtiOverview.summary || "Official-source monitoring evidence is available.";
  }
  return json({
    authorized: true,
    overview: {
      ...overview,
      moduleStatuses,
      moduleSummaries,
      agti: agtiOverview || null
    }
  }, 200, origin);
});
