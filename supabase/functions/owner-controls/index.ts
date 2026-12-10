import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluateOwnerControlsAccess } from "../_shared/owner-controls-security.mjs";
import { summarizeGitHubDeploymentEvidence } from "../_shared/owner-controls-github.mjs";
import { summarizeExecutiveOverview, summarizeInvoiceRegressionEvidence, summarizePerformanceEvidence, summarizeWorkflowVerificationEvidence } from "../_shared/owner-controls-operations.mjs";
import { summarizeOwnerRootCauses } from "../_shared/owner-controls-root-cause.mjs";

const allowedOrigins = new Set([
  "https://plivex.in",
  "https://www.plivex.in"
]);
const protectedApiFunctions = [
  "save-invoice",
  "global-invoices",
  "global-quotations",
  "workspace-records",
  "assistant-chat",
  "owner-controls"
];

function corsHeadersFor(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-client-platform, x-client-platform-version, x-client-runtime, x-client-runtime-version, x-client-device-id",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(body: Record<string, unknown>, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(origin), "Content-Type": "application/json", "Cache-Control": "no-store" }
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

async function runProtectedApiDiagnostics(supabaseUrl: string, anonKey: string) {
  const checkedAt = new Date().toISOString();
  const results = await Promise.all(protectedApiFunctions.map(async (functionName) => {
    const started = performance.now();
    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
        method: "POST",
        headers: { apikey: anonKey, "content-type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(8000)
      });
      const httpStatus = response.status;
      await response.body?.cancel();
      const rejected = httpStatus === 401 || httpStatus === 403;
      return {
        functionName,
        status: rejected ? "passed" : "failed",
        httpStatus,
        durationMs: Math.min(15000, Math.max(0, Math.round(performance.now() - started))),
        responseClass: rejected
          ? (httpStatus === 401 ? "gateway_auth_rejection" : "handler_auth_rejection")
          : "unexpected_response"
      };
    } catch {
      return {
        functionName,
        status: "failed",
        httpStatus: 599,
        durationMs: Math.min(15000, Math.max(0, Math.round(performance.now() - started))),
        responseClass: "network_error"
      };
    }
  }));
  return { checkedAt, results };
}

async function loadGitHubDeploymentEvidence() {
  const checkedAt = new Date().toISOString();
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Plivex-Owner-Controls",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  const options = { headers, signal: AbortSignal.timeout(7000) };
  try {
    const [commitResponse, runsResponse] = await Promise.all([
      fetch("https://api.github.com/repos/pycgamingstudio-sys/Plivex.in/commits/main", options),
      fetch("https://api.github.com/repos/pycgamingstudio-sys/Plivex.in/actions/runs?branch=main&per_page=100", options)
    ]);
    if (!commitResponse.ok || !runsResponse.ok) {
      const status = !commitResponse.ok ? commitResponse.status : runsResponse.status;
      return { status: "Unavailable", checkedAt, summary: `GitHub deployment evidence could not be loaded (HTTP ${status}).` };
    }
    const [commit, runPayload] = await Promise.all([commitResponse.json(), runsResponse.json()]);
    return summarizeGitHubDeploymentEvidence({ commit, workflowRuns: runPayload?.workflow_runs, checkedAt });
  } catch {
    return { status: "Unavailable", checkedAt, summary: "GitHub deployment evidence could not be reached; no health state was inferred." };
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeadersFor(origin) });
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
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) return json({ authorized: false, error: "Invalid authentication token" }, 401, origin);

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return json({ authorized: false, error: "Authentication token could not be verified" }, 401, origin);

  const access = evaluateOwnerControlsAccess({ claims, ownerId, userId: user.id });
  if (!access.allowed) {
    if (access.reason === "mfa_required") return json({ authorized: false, mfaRequired: true, error: "Complete authenticator verification to continue." }, 200, origin);
    return json({ authorized: false, error: "Platform Owner access denied" }, 403, origin);
  }

  let body: { action?: string; candidateId?: string; incidentId?: string; notificationId?: string; decision?: string; note?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400, origin); }
  if (!["overview", "agti_review_queue", "agti_review_candidate", "api_diagnostics", "api_diagnostics_overview", "database_diagnostics", "database_diagnostics_overview", "security_diagnostics", "security_diagnostics_overview", "browser_diagnostics_overview", "incidents_overview", "notifications_overview", "audit_overview", "update_incident", "mark_notification", "nova_monitoring_overview", "nova_learning_overview", "nova_learning_review", "revenue_overview", "country_operations_overview"].includes(body.action || "")) {
    return json({ error: "Unsupported action" }, 400, origin);
  }

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) return json({ authorized: false, error: "Owner Controls service is not fully configured" }, 503, origin);
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body.action === "api_diagnostics") {
    const report = await runProtectedApiDiagnostics(supabaseUrl, anonKey);
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_record_api_diagnostics", {
      p_checked_at: report.checkedAt,
      p_results: report.results,
      p_actor_user_id: user.id
    });
    if (diagnosticsError || !diagnostics) return json({ authorized: true, error: "API diagnostic evidence could not be persisted." }, 503, origin);
    return json({ authorized: true, diagnostics, results: report.results }, 200, origin);
  }

  if (body.action === "country_operations_overview") {
    const { data: countryOperations, error: countryError } = await admin.rpc("owner_controls_country_operations_overview");
    if (countryError) return json({ error: "Country operations evidence is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, countryOperations }, 200, origin);
  }

  if (body.action === "revenue_overview") {
    const { data: revenue, error: revenueError } = await admin.rpc("owner_controls_revenue_overview");
    if (revenueError) return json({ error: "Revenue ledger overview is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, revenue }, 200, origin);
  }

  if (body.action === "nova_monitoring_overview") {
    const { data: monitoring, error: monitoringError } = await admin.rpc("owner_controls_nova_monitoring_overview");
    if (monitoringError) return json({ error: "Nova telemetry is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, monitoring }, 200, origin);
  }


  if (body.action === "nova_learning_overview") {
    const [{ data: candidates, error: candidateError }, { count: pendingCount, error: countError }] = await Promise.all([
      admin.from("nova_learning_candidates")
        .select("id,scope,change_type,status,version,evidence_ids,anonymized,evaluation,release,created_at,updated_at")
        .eq("scope", "global_anonymized").is("workspace_id", null).eq("anonymized", true)
        .order("updated_at", { ascending: false }).limit(30),
      admin.from("nova_learning_candidates").select("id", { count: "exact", head: true })
        .eq("scope", "global_anonymized").is("workspace_id", null).eq("anonymized", true)
        .in("status", ["proposed", "evaluated"])
    ]);
    if (candidateError || countError) return json({ authorized: true, error: "Nova learning records are temporarily unavailable." }, 503, origin);
    return json({ authorized: true, learning: { candidates: candidates || [], pendingCount: pendingCount || 0, privacyScope: "Anonymized global candidates only. Workspace and personal learning records are not exposed here." } }, 200, origin);
  }

  if (body.action === "nova_learning_review") {
    const candidateId = String(body.candidateId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId)
      || !["approve", "reject"].includes(String(body.decision || ""))) {
      return json({ authorized: true, error: "A valid candidate and review decision are required." }, 400, origin);
    }
    const { data: candidate, error: candidateReadError } = await admin.from("nova_learning_candidates")
      .select("id,status,version,evaluation,release,scope,anonymized,workspace_id")
      .eq("id", candidateId).eq("scope", "global_anonymized").is("workspace_id", null)
      .eq("anonymized", true).maybeSingle();
    if (candidateReadError || !candidate) return json({ authorized: true, error: "Anonymized learning candidate was not found." }, 404, origin);
    if (candidate.status !== "evaluated") return json({ authorized: true, error: "Only evaluated candidates can be reviewed." }, 409, origin);
    if (body.decision === "approve" && candidate.evaluation?.passed !== true) {
      return json({ authorized: true, error: "A passing offline evaluation is required before approval." }, 409, origin);
    }
    const approvedAt = new Date().toISOString();
    const nextStatus = body.decision === "approve" ? "approved" : "rejected";
    const release = body.decision === "approve"
      ? { ...(candidate.release && typeof candidate.release === "object" ? candidate.release : {}), approvedBy: user.id, approvedAt, staged: false }
      : { ...(candidate.release && typeof candidate.release === "object" ? candidate.release : {}), rejectedBy: user.id, rejectedAt: approvedAt, reason: String(body.note || "Rejected by Platform Owner").slice(0, 240) };
    const { data: reviewed, error: reviewError } = await admin.from("nova_learning_candidates")
      .update({ status: nextStatus, release, version: candidate.version + 1, updated_at: approvedAt })
      .eq("id", candidateId).eq("status", "evaluated").eq("version", candidate.version)
      .select("id,status,version,scope,change_type,updated_at").maybeSingle();
    if (reviewError || !reviewed) return json({ authorized: true, error: "Candidate changed during review. Refresh and retry." }, 409, origin);
    const { error: eventError } = await admin.from("nova_learning_events").insert({
      candidate_id: candidateId, actor_id: user.id, event_type: nextStatus,
      evidence: { ownerDecision: body.decision, version: reviewed.version, evaluationPassed: candidate.evaluation?.passed === true }
    });
    if (eventError) return json({ authorized: true, error: "Review was saved but its audit event could not be recorded." }, 503, origin);
    return json({ authorized: true, review: reviewed }, 200, origin);
  }

  if (body.action === "incidents_overview") {
    const { data: incidents, error: incidentsError } = await admin.rpc("owner_controls_incidents_overview");
    if (incidentsError) return json({ error: "Incident history is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, incidents }, 200, origin);
  }

  if (body.action === "notifications_overview") {
    const { data: notifications, error: notificationsError } = await admin.rpc("owner_controls_notifications_overview");
    if (notificationsError) return json({ error: "Owner notifications are temporarily unavailable." }, 503, origin);
    return json({ authorized: true, notifications }, 200, origin);
  }

  if (body.action === "audit_overview") {
    const { data: audit, error: auditError } = await admin.rpc("owner_controls_audit_overview");
    if (auditError) return json({ error: "Owner audit history is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, audit }, 200, origin);
  }

  if (body.action === "update_incident") {
    const incidentId = typeof body.incidentId === "string" ? body.incidentId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(incidentId)
      || !["acknowledged", "resolved"].includes(body.decision || "")) {
      return json({ error: "Invalid incident action" }, 400, origin);
    }
    const { data: result, error: updateError } = await admin.rpc("owner_controls_update_incident", {
      p_incident_id: incidentId, p_decision: body.decision, p_actor_user_id: user.id
    });
    if (updateError) return json({ error: "Incident action could not be saved." }, 409, origin);
    return json({ authorized: true, result }, 200, origin);
  }

  if (body.action === "mark_notification") {
    const notificationId = typeof body.notificationId === "string" ? body.notificationId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notificationId)
      || !["read", "unread"].includes(body.decision || "")) {
      return json({ error: "Invalid notification action" }, 400, origin);
    }
    const { data: result, error: updateError } = await admin.rpc("owner_controls_mark_notification", {
      p_notification_id: notificationId, p_decision: body.decision, p_actor_user_id: user.id
    });
    if (updateError) return json({ error: "Notification action could not be saved." }, 409, origin);
    return json({ authorized: true, result }, 200, origin);
  }

  if (body.action === "browser_diagnostics_overview") {
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_browser_scan_overview");
    if (diagnosticsError) return json({ error: "Browser scan evidence is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, diagnostics: diagnostics || { run: null, checks: [] } }, 200, origin);
  }

  if (body.action === "security_diagnostics_overview") {
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_security_diagnostics_overview");
    if (diagnosticsError) return json({ error: "Security diagnostic evidence is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, diagnostics: diagnostics || { status: "Untested" } }, 200, origin);
  }

  if (body.action === "security_diagnostics") {
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_run_security_diagnostics", { p_actor_user_id: user.id });
    if (diagnosticsError || !diagnostics) return json({ authorized: true, error: "Read-only security diagnostics could not complete." }, 503, origin);
    return json({ authorized: true, diagnostics }, 200, origin);
  }

  if (body.action === "database_diagnostics_overview") {
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_database_diagnostics_overview");
    if (diagnosticsError) return json({ error: "Database diagnostic evidence is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, diagnostics: diagnostics || { status: "Untested", checks: [] } }, 200, origin);
  }

  if (body.action === "database_diagnostics") {
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_run_database_diagnostics", { p_actor_user_id: user.id });
    if (diagnosticsError || !diagnostics) return json({ authorized: true, error: "Read-only database diagnostics could not complete." }, 503, origin);
    return json({ authorized: true, diagnostics }, 200, origin);
  }

  if (body.action === "api_diagnostics_overview") {
    const { data: diagnostics, error: diagnosticsError } = await admin.rpc("owner_controls_api_diagnostics_overview");
    if (diagnosticsError) return json({ error: "API diagnostic evidence is temporarily unavailable." }, 503, origin);
    return json({ authorized: true, diagnostics: diagnostics || { run: null, checks: [] } }, 200, origin);
  }

  if (body.action === "agti_review_queue") {
    const [{ data: queue, error: queueError }, { data: modules, error: modulesError }] = await Promise.all([
      admin.rpc("owner_controls_agti_review_queue"),
      admin.rpc("owner_controls_modules_overview")
    ]);
    if (queueError || modulesError) return json({ error: "Owner review evidence is temporarily unavailable" }, 503, origin);
    return json({ authorized: true, queue, moduleRegistry: modules }, 200, origin);
  }

  if (body.action === "agti_review_candidate") {
    const candidateId = typeof body.candidateId === "string" ? body.candidateId : "";
    const decision = body.decision;
    const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId)
      || !["approved_for_analysis", "rejected"].includes(decision || "")) {
      return json({ error: "Invalid AGTI review decision" }, 400, origin);
    }
    const { data: review, error: reviewError } = await admin.rpc("owner_controls_review_agti_candidate", {
      p_candidate_id: candidateId, p_decision: decision, p_note: note, p_actor_user_id: user.id
    });
    if (reviewError) return json({ error: reviewError.message.includes("not found") ? "This candidate was already reviewed or is no longer pending." : "AGTI review could not be saved." }, 409, origin);
    return json({ authorized: true, review }, 200, origin);
  }

  const { data: overview, error: overviewError } = await admin.rpc("owner_controls_overview");
  if (overviewError || !overview || typeof overview !== "object") {
    return json({ authorized: true, overview: {
      monitoringEnabled: false, evidenceConnected: false, lastRunAt: null,
      openIncidents: null, moduleStatuses: {}, moduleSummaries: {}
    } }, 200, origin);
  }

  const [agtiResult, registryResult, apiDiagnosticsResult, databaseDiagnosticsResult, securityDiagnosticsResult, browserDiagnosticsResult, customerOverviewResult] = await Promise.all([
    admin.rpc("agti_get_source_watch_overview"),
    admin.rpc("owner_controls_modules_overview"),
    admin.rpc("owner_controls_api_diagnostics_overview"),
    admin.rpc("owner_controls_database_diagnostics_overview"),
    admin.rpc("owner_controls_security_diagnostics_overview"),
    admin.rpc("owner_controls_browser_scan_overview"),
    admin.rpc("owner_controls_customer_overview")
  ]);
  const agtiOverview = agtiResult.data;
  const moduleRegistry = registryResult.data;
  const apiDiagnosticsOverview = apiDiagnosticsResult.data;
  const databaseDiagnosticsOverview = databaseDiagnosticsResult.data;
  const securityDiagnosticsOverview = securityDiagnosticsResult.data;
  const browserDiagnosticsOverview = browserDiagnosticsResult.data;
  const githubDeploymentOverview = await loadGitHubDeploymentEvidence();
  const systemConfigurationChecks = [
    { key: "SUPABASE_URL", configured: Boolean(supabaseUrl) },
    { key: "SUPABASE_ANON_KEY", configured: Boolean(anonKey) },
    { key: "SUPABASE_SERVICE_ROLE_KEY", configured: Boolean(serviceRoleKey) },
    { key: "OWNER_AUTH_USER_ID", configured: Boolean(ownerId) }
  ];
  const systemConfigurationOverview = {
    status: "Degraded",
    configuredCount: systemConfigurationChecks.filter((item) => item.configured).length,
    totalCount: systemConfigurationChecks.length,
    checks: systemConfigurationChecks,
    summary: "Core Owner Controls runtime variables are present. Secret values are never returned. Third-party payment, email, WhatsApp, external API and Cloudflare deployment credentials are outside this limited check."
  };
  const moduleStatuses: Record<string, string> = {};
  const moduleSummaries: Record<string, string> = {};
  for (const module of moduleRegistry?.modules || []) {
    moduleStatuses[module.name] = module.status || "Untested";
    moduleSummaries[module.name] = module.summary || "No verified evidence is available.";
  }
  Object.assign(moduleStatuses, overview.moduleStatuses || {});
  Object.assign(moduleSummaries, overview.moduleSummaries || {});
  moduleStatuses["GitHub & Deployment Center"] = githubDeploymentOverview.status;
  moduleSummaries["GitHub & Deployment Center"] = githubDeploymentOverview.summary;
  moduleStatuses["System Configuration"] = systemConfigurationOverview.status;
  moduleSummaries["System Configuration"] = systemConfigurationOverview.summary;
  const invoiceRegressionOverview = summarizeInvoiceRegressionEvidence({ githubDeployment: githubDeploymentOverview });
  const workflowVerificationOverview = summarizeWorkflowVerificationEvidence({ githubDeployment: githubDeploymentOverview });
  moduleStatuses["Button & Workflow Verification"] = workflowVerificationOverview.status;
  moduleSummaries["Button & Workflow Verification"] = workflowVerificationOverview.summary;
  moduleStatuses["Invoice & Financial Verification"] = invoiceRegressionOverview.status;
  moduleSummaries["Invoice & Financial Verification"] = invoiceRegressionOverview.summary;
  const customerManagement = customerOverviewResult.data;
  if (customerOverviewResult.error || !customerManagement) {
    moduleStatuses["Customer Management"] = "Unavailable";
    moduleSummaries["Customer Management"] = "Aggregate customer storage evidence could not be loaded.";
  } else {
    moduleStatuses["Customer Management"] = customerManagement.status || "Untested";
    moduleSummaries["Customer Management"] = `Aggregate client records only: India ${customerManagement.indiaClientCount ?? "—"}, Global ${customerManagement.globalClientCount ?? "—"}, total ${customerManagement.totalClientCount ?? "—"}. ${customerManagement.scope || "Customer CRUD workflows and tenant isolation are not certified by this check."}`;
  }
  if (agtiResult.error || !agtiOverview) {
    moduleStatuses["Autonomous Global Tax Intelligence (AGTI)"] = "Unavailable";
    moduleSummaries["Autonomous Global Tax Intelligence (AGTI)"] = "AGTI evidence could not be loaded from the private source-watch store.";
  } else {
    moduleStatuses["Autonomous Global Tax Intelligence (AGTI)"] = agtiOverview.status || "Untested";
    moduleSummaries["Autonomous Global Tax Intelligence (AGTI)"] = agtiOverview.summary || "Official-source monitoring evidence is available.";
  }
  if (!apiDiagnosticsResult.error && apiDiagnosticsOverview?.run) {
    moduleStatuses["API Diagnostics"] = apiDiagnosticsOverview.run.status || "Untested";
    moduleSummaries["API Diagnostics"] = `Unauthenticated access-boundary probes: ${apiDiagnosticsOverview.run.passedCount} of ${apiDiagnosticsOverview.run.resultCount} protected Edge Functions rejected requests as expected. This does not verify authenticated business operations.`;
  } else if (apiDiagnosticsResult.error) {
    moduleStatuses["API Diagnostics"] = "Unavailable";
    moduleSummaries["API Diagnostics"] = "Persisted API diagnostic evidence could not be loaded.";
  }
  if (!databaseDiagnosticsResult.error && databaseDiagnosticsOverview) {
    moduleStatuses["Database Inspector"] = databaseDiagnosticsOverview.status || "Untested";
    moduleSummaries["Database Inspector"] = databaseDiagnosticsOverview.status === "Untested"
      ? "No database diagnostic run has been recorded yet."
      : `Read-only database diagnostics: ${databaseDiagnosticsOverview.migrations?.count ?? "—"} migration records; RLS enabled on ${databaseDiagnosticsOverview.tenantTableRls?.verifiedTables ?? 0} of 12 required tenant tables. RLS configuration does not prove tenant isolation.`;
  } else if (databaseDiagnosticsResult.error) {
    moduleStatuses["Database Inspector"] = "Unavailable";
    moduleSummaries["Database Inspector"] = "Persisted database diagnostic evidence could not be loaded.";
  }
  if (!browserDiagnosticsResult.error && browserDiagnosticsOverview) {
    const browserRun = browserDiagnosticsOverview.run;
    moduleStatuses["Deep Website Scanner"] = browserRun?.status || "Untested";
    moduleSummaries["Deep Website Scanner"] = browserRun
      ? `Scheduled Chromium browser checks: ${browserRun.passedCount ?? 0} of ${browserRun.resultCount ?? 18} desktop/mobile route combinations passed. This does not verify authenticated workflows or business actions.`
      : "No scheduled desktop/mobile browser scan has been recorded yet.";
  } else if (browserDiagnosticsResult.error) {
    moduleStatuses["Deep Website Scanner"] = "Unavailable";
    moduleSummaries["Deep Website Scanner"] = "Persisted browser scan evidence could not be loaded.";
  }
  if (!securityDiagnosticsResult.error && securityDiagnosticsOverview) {
    moduleStatuses["Security Operations Center"] = securityDiagnosticsOverview.status || "Untested";
    const securitySummary = securityDiagnosticsOverview.summary || {};
    moduleSummaries["Security Operations Center"] = securityDiagnosticsOverview.status === "Untested"
      ? "No security diagnostic run has been recorded yet."
      : `Read-only security audit: ${securitySummary.exposedTablesWithoutRls ?? 0} exposed tables without RLS; ${securitySummary.exposedSecurityDefinerFunctions ?? 0} exposed SECURITY DEFINER functions; ${securitySummary.securityDefinerFunctionsWithoutSearchPath ?? 0} exposed definer functions missing search_path. No automatic changes were made.`;
  } else if (securityDiagnosticsResult.error) {
    moduleStatuses["Security Operations Center"] = "Unavailable";
    moduleSummaries["Security Operations Center"] = "Persisted security diagnostic evidence could not be loaded.";
  }
  const performanceOverview = summarizePerformanceEvidence({
    apiChecks: apiDiagnosticsOverview?.checks || [],
    browserChecks: browserDiagnosticsOverview?.checks || [],
    publicChecks: overview.recentChecks || [],
    apiCheckedAt: apiDiagnosticsOverview?.run?.checkedAt || null,
    browserCheckedAt: browserDiagnosticsOverview?.run?.checkedAt || null,
    publicCheckedAt: overview.lastRunAt || null,
    checkedAt: new Date().toISOString()
  });
  moduleStatuses["Performance Intelligence"] = performanceOverview.status;
  moduleSummaries["Performance Intelligence"] = performanceOverview.summary;

  const rootCauseStatuses = { ...moduleStatuses };
  const rootCauseSummaries = { ...moduleSummaries };
  delete rootCauseStatuses["AI Root Cause Detective"];
  delete rootCauseSummaries["AI Root Cause Detective"];
  delete rootCauseStatuses["Executive Overview"];
  delete rootCauseSummaries["Executive Overview"];
  const rootCauseOverview = summarizeOwnerRootCauses({
    moduleStatuses: rootCauseStatuses,
    moduleSummaries: rootCauseSummaries,
    openIncidents: overview.openIncidents || 0
  });
  moduleStatuses["AI Root Cause Detective"] = rootCauseOverview.status;
  moduleSummaries["AI Root Cause Detective"] = rootCauseOverview.summary;

  const executiveOverview = summarizeExecutiveOverview({
    moduleStatuses,
    openIncidents: overview.openIncidents || 0
  });
  moduleStatuses["Executive Overview"] = executiveOverview.status;
  moduleSummaries["Executive Overview"] = executiveOverview.summary;
  return json({ authorized: true, overview: {
    ...overview, moduleStatuses, moduleSummaries,
    agti: agtiOverview || null, moduleRegistry: moduleRegistry || null, browserDiagnostics: browserDiagnosticsOverview || null,
    githubDeployment: githubDeploymentOverview,
    customerManagement: customerManagement || null,
    systemConfiguration: systemConfigurationOverview,
    invoiceRegression: invoiceRegressionOverview,
    performanceOverview, workflowVerificationOverview, rootCauseOverview, executiveOverview
  } }, 200, origin);
});
