import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";
import { validateOwnerBrowserScanReport, validateOwnerCountryOperationsReport, validateOwnerPublicScanReport } from "../_shared/owner-controls-evidence.mjs";
import { runProtectedApiDiagnostics } from "../_shared/owner-controls-diagnostics.mjs";
import {
  isTrustedOwnerControlsWorkflowClaims,
  OWNER_CONTROLS_OIDC_AUDIENCE,
  OWNER_CONTROLS_OIDC_REPOSITORY
} from "../_shared/owner-controls-oidc.mjs";

const githubKeys = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

async function verifyWorkflowIdentity(token: string) {
  if (!token || token.length > 20_000) return false;
  try {
    const { payload } = await jwtVerify(token, githubKeys, {
      issuer: "https://token.actions.githubusercontent.com",
      audience: OWNER_CONTROLS_OIDC_AUDIENCE,
      algorithms: ["RS256"]
    });
    return payload.repository === OWNER_CONTROLS_OIDC_REPOSITORY
      && isTrustedOwnerControlsWorkflowClaims(payload);
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!await verifyWorkflowIdentity(token)) {
    return json({ error: "GitHub Actions workflow identity could not be verified" }, 401);
  }

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 100_000) return json({ error: "Report too large" }, 413);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Evidence storage is not configured" }, 503);

  let raw = "";
  try { raw = await req.text(); } catch { return json({ error: "Unable to read request body" }, 400); }
  if (raw.length > 100_000) return json({ error: "Report too large" }, 413);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid JSON report" }, 400); }

  const reportScope = payload && typeof payload === "object"
    ? (payload as Record<string, unknown>).scope : null;
  const isBrowserReport = reportScope === "public browser rendering and asset checks";
  const isCountryReport = reportScope === "seven-country tax and currency regression";
  const isScheduledDiagnostics = reportScope === "scheduled owner diagnostics";
  const validation = isScheduledDiagnostics
    ? { valid: true, report: null, reason: null }
    : isBrowserReport
      ? validateOwnerBrowserScanReport(payload)
      : isCountryReport
        ? validateOwnerCountryOperationsReport(payload)
        : validateOwnerPublicScanReport(payload);
  const validatedReport = validation.report;
  if (!isScheduledDiagnostics && (!validation.valid || !validatedReport)) {
    const label = isBrowserReport ? "browser" : isCountryReport ? "country operations" : "public scan";
    return json({ error: `Invalid ${label} report`, reason: validation.reason }, 400);
  }

  const client = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (isScheduledDiagnostics) {
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!anonKey) return json({ error: "API diagnostic configuration is unavailable" }, 503);
    const apiReport = await runProtectedApiDiagnostics({ supabaseUrl, anonKey });
    const [apiResult, databaseResult, securityResult] = await Promise.all([
      client.rpc("owner_controls_record_api_diagnostics", {
        p_checked_at: apiReport.checkedAt,
        p_results: apiReport.results,
        p_actor_user_id: null
      }),
      client.rpc("owner_controls_run_database_diagnostics", { p_actor_user_id: null }),
      client.rpc("owner_controls_run_security_diagnostics", { p_actor_user_id: null })
    ]);
    const failures = [
      apiResult.error && "API diagnostics",
      databaseResult.error && "database diagnostics",
      securityResult.error && "security diagnostics"
    ].filter(Boolean);
    if (failures.length) {
      return json({ error: "Some scheduled diagnostics could not be stored", failedDepartments: failures }, 503);
    }
    return json({
      accepted: true,
      source: "github_actions",
      checkedAt: apiReport.checkedAt,
      api: apiResult.data,
      database: databaseResult.data,
      security: securityResult.data
    }, 201);
  }
  if (!validatedReport) return json({ error: "Invalid report" }, 400);

  const rpc = isBrowserReport ? "owner_controls_ingest_browser_scan"
    : isCountryReport ? "owner_controls_ingest_country_operations"
      : "owner_controls_ingest_public_scan";
  const { data: stored, error } = await client.rpc(rpc, { p_report: validatedReport });
  if (error || !stored) return json({ error: "Evidence could not be stored" }, 503);
  const runId = typeof stored === "string" ? stored : stored.runId;
  const restrictedCount = isCountryReport
    ? (validatedReport as { summary?: { restrictedChecks?: number } }).summary?.restrictedChecks ?? null
    : null;

  return json({
    accepted: true, runId, checkedAt: validatedReport.checkedAt,
    resultCount: validatedReport.results.length,
    failedCount: validatedReport.results.filter((item) => item.status === "failed").length,
    restrictedCount
  }, 201);
});
