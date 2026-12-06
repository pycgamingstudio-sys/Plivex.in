import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";
import { validateOwnerPublicScanReport } from "../_shared/owner-controls-evidence.mjs";

const EXPECTED_AUDIENCE = "https://plivex.in/owner-controls-ingest";
const EXPECTED_REPOSITORY = "pycgamingstudio-sys/Plivex.in";
const EXPECTED_REF = "refs/heads/main";
const EXPECTED_WORKFLOW = "pycgamingstudio-sys/Plivex.in/.github/workflows/owner-health-scan.yml@refs/heads/main";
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
      audience: EXPECTED_AUDIENCE,
      algorithms: ["RS256"]
    });
    return payload.repository === EXPECTED_REPOSITORY
      && payload.ref === EXPECTED_REF
      && payload.workflow_ref === EXPECTED_WORKFLOW
      && ["schedule", "workflow_dispatch"].includes(String(payload.event_name));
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

  const validation = validateOwnerPublicScanReport(payload);
  const validatedReport = validation.report;
  if (!validation.valid || !validatedReport) return json({ error: "Invalid public scan report", reason: validation.reason }, 400);

  const client = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: runId, error } = await client.rpc("owner_controls_ingest_public_scan", { p_report: validatedReport });
  if (error || !runId) return json({ error: "Evidence could not be stored" }, 503);

  return json({
    accepted: true, runId, checkedAt: validatedReport.checkedAt,
    resultCount: validatedReport.results.length,
    failedCount: validatedReport.results.filter((item) => item.status === "failed").length
  }, 201);
});
