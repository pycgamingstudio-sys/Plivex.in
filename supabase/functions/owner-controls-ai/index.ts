import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://plivex.in", "https://www.plivex.in"]);
const json = (body: Record<string, unknown>, status = 200, origin: string | null = null) => {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  };
  if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers });
};

function readClaims(token: string) {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
  } catch { return null; }
}

function safeModuleEvidence(overview: any, registry: any) {
  const modules = Array.isArray(registry?.modules) ? registry.modules : [];
  const statuses = overview?.moduleStatuses && typeof overview.moduleStatuses === "object" ? overview.moduleStatuses : {};
  const summaries = overview?.moduleSummaries && typeof overview.moduleSummaries === "object" ? overview.moduleSummaries : {};
  return modules.slice(0, 30).map((item: any) => ({
    department: String(item?.name || "").slice(0, 100),
    status: String(statuses[item?.name] || item?.status || "Untested").slice(0, 40),
    evidence: String(summaries[item?.name] || item?.summary || "No evidence available.").slice(0, 500)
  }));
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: json({}, 200, origin).headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403);

  const authorization = req.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return json({ error: "Authentication required" }, 401, origin);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const ownerId = Deno.env.get("OWNER_AUTH_USER_ID");
  const geminiKey = Deno.env.get("OWNER_CONTROLS_GEMINI_API_KEY") || Deno.env.get("GEMINI_API_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !ownerId || !geminiKey) {
    return json({ error: "Private Controls AI is not fully configured. No workspace AI fallback is used." }, 503, origin);
  }

  const claims = readClaims(token);
  if (!claims || claims.aal !== "aal2") return json({ error: "Owner MFA verification (AAL2) is required." }, 403, origin);
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user || user.id !== ownerId) return json({ error: "Platform Owner access denied." }, 403, origin);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400, origin); }
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 1800) : "";
  if (!message) return json({ error: "Write a question or task for Controls AI." }, 400, origin);

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const [overviewResult, registryResult, agtiResult, queueResult, novaResult, apiResult, dbResult, securityResult, browserResult] = await Promise.all([
    admin.rpc("owner_controls_overview"),
    admin.rpc("owner_controls_modules_overview"),
    admin.rpc("agti_get_source_watch_overview"),
    admin.rpc("owner_controls_agti_review_queue"),
    admin.rpc("owner_controls_nova_monitoring_overview"),
    admin.rpc("owner_controls_api_diagnostics_overview"),
    admin.rpc("owner_controls_database_diagnostics_overview"),
    admin.rpc("owner_controls_security_diagnostics_overview"),
    admin.rpc("owner_controls_browser_scan_overview")
  ]);
  const failures = [overviewResult, registryResult, agtiResult, queueResult].filter((r) => r.error);
  if (failures.length) return json({ error: "Current Controls evidence could not be loaded completely. Refresh the dashboard and retry." }, 503, origin);

  const evidence = {
    checkedAt: new Date().toISOString(),
    departments: safeModuleEvidence(overviewResult.data, registryResult.data),
    incidents: {
      openCount: Number(overviewResult.data?.openIncidents || 0),
      recent: Array.isArray(overviewResult.data?.incidents) ? overviewResult.data.incidents.slice(0, 8).map((item: any) => ({
        title: String(item?.title || "").slice(0, 140),
        severity: String(item?.severity || "").slice(0, 30),
        status: String(item?.status || "").slice(0, 30),
        occurrences: Number(item?.occurrences || 0)
      })) : []
    },
    agti: {
      overview: agtiResult.data,
      reviewQueue: queueResult.data
    },
    novaMonitoring: novaResult.error ? { unavailable: true } : novaResult.data,
    apiDiagnostics: apiResult.error ? { unavailable: true } : apiResult.data,
    databaseDiagnostics: dbResult.error ? { unavailable: true } : dbResult.data,
    securityDiagnostics: securityResult.error ? { unavailable: true } : securityResult.data,
    browserDiagnostics: browserResult.error ? { unavailable: true } : browserResult.data
  };
  const systemInstruction = `You are Plivex Controls AI, a separate private operations assistant for the Platform Owner. You are NOT the workspace Nova assistant and must never act as it. Your only purpose is to monitor and explain Plivex Controls, diagnose platform issues, AGTI global tax-source evidence, Nova service health, tests, security, deployments and quality gaps. Use only the supplied redacted operational evidence; clearly distinguish facts, hypotheses and unknowns. Never claim a test passed unless the evidence says so. Never say a page-content hash proves a legal tax change. For tax, identify official-source evidence and pending human/legal verification; never publish or alter tax rules. You are read-only: do not claim to change code, run deployments, edit settings, contact customers, or execute production actions. Give precise next steps, identify which department needs attention, and ask for approval before any future write operation. Do not request or reveal secrets, customer data, prompts, raw logs, or personal workspace conversation content. If evidence is missing or stale, say so. Reply in the user's language when possible.`;
  const prompt = `CURRENT PRIVATE CONTROLS EVIDENCE (redacted summaries only):\n${JSON.stringify(evidence).slice(0, 18000)}\n\nOWNER QUESTION:\n${message}`;
  let response: Response;
  try {
    response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1400 }
      })
    });
  } catch {
    return json({ error: "Controls AI provider is temporarily unavailable. Your message was not stored." }, 503, origin);
  }
  if (!response.ok) {
    const status = response.status === 429 ? 429 : 502;
    return json({ error: status === 429 ? "Controls AI free-tier quota is temporarily exhausted. Try again after the quota resets." : "Controls AI could not complete the analysis." }, status, origin);
  }
  const result = await response.json();
  const reply = result?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("").trim();
  if (!reply) return json({ error: "Controls AI returned no analysis. Please retry." }, 502, origin);
  return json({ authorized: true, reply, evidenceCheckedAt: evidence.checkedAt, scope: "Private Controls evidence only; no workspace chat history or customer records." }, 200, origin);
});
