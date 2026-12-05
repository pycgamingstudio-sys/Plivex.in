import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { matchesIngestToken, validateOwnerPublicScanReport } from "../_shared/owner-controls-evidence.mjs";

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const expectedToken = Deno.env.get("OWNER_CONTROLS_INGEST_TOKEN");
  const providedToken = req.headers.get("x-owner-controls-token") || "";
  if (!matchesIngestToken(providedToken, expectedToken || "")) return json({ error: "Ingest authentication failed" }, 401);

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
