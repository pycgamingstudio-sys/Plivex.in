import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluateOwnerControlsAccess } from "../_shared/owner-controls-security.mjs";
import { summarizeGitHubDeploymentEvidence } from "../_shared/owner-controls-github.mjs";
import { summarizeExecutiveOverview, summarizeInvoiceRegressionEvidence, summarizePerformanceEvidence, summarizeWorkflowVerificationEvidence } from "../_shared/owner-controls-operations.mjs";
import { summarizeOwnerRootCauses } from "../_shared/owner-controls-root-cause.mjs";
import { createNovaLearningCandidate, evaluateNovaLearningCandidate } from "../_shared/assistant-learning-governance.mjs";
import { evaluateNovaRetrievalCandidate, NOVA_DEFAULT_RETRIEVAL_CONFIG } from "../_shared/assistant-learning-evaluator.mjs";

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

  let body: { action?: string; candidateId?: string; incidentId?: string; notificationId?: string; decision?: string; note?: string; changeSummary?: string; evidenceIds?: unknown[]; proposal?: Record<string, unknown>; rolloutPercent?: number; reason?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400, origin); }
  if (!["overview", "agti_review_queue", "agti_review_candidate", "api_diagnostics", "api_diagnostics_overview", "database_diagnostics", "database_diagnostics_overview", "security_diagnostics", "security_diagnostics_overview", "browser_diagnostics_overview", "incidents_overview", "notifications_overview", "audit_overview", "update_incident", "mark_notification", "nova_monitoring_overview", "nova_learning_overview", "nova_learning_observe", "nova_learning_propose", "nova_learning_evaluate", "nova_learning_review", "nova_learning_stage", "nova_learning_rollout", "nova_learning_rollback", "revenue_overview", "country_operations_overview"].includes(body.action || "")) {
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



  if (body.action === "nova_learning_observe") {
    const windowEnd = new Date();
    windowEnd.setUTCHours(0, 0, 0, 0);
    const windowStart = new Date(windowEnd.getTime() - 30 * 86400000);
    const { data: signals, error: signalsError } = await admin.from("nova_interaction_feedback")
      .select("feedback,reason_code").gte("created_at", windowStart.toISOString()).lt("created_at", windowEnd.toISOString()).limit(10000);
    if (signalsError) return json({ authorized: true, error: "Interaction feedback signals are unavailable." }, 503, origin);
    if ((signals || []).length >= 10000) return json({ authorized: true, error: "Feedback observation exceeded the safe aggregation cap; no partial evidence was created." }, 413, origin);
    const counts = new Map();
    for (const signal of signals || []) {
      const reasonCode = signal.reason_code || "none";
      const key = String(signal.feedback) + "|" + reasonCode;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const snapshots = [...counts.entries()].filter(([, count]) => count >= 5).map(([key, sampleCount]) => {
      const [feedback, reasonCode] = key.split("|");
      return { signal_type: "interaction_feedback", feedback, reason_code: reasonCode, sample_count: sampleCount, window_start: windowStart.toISOString(), window_end: windowEnd.toISOString() };
    });
    if (!snapshots.length) return json({ authorized: true, evidence: [], message: "No aggregate signal reached the privacy minimum of five responses." }, 200, origin);
    const { data: evidence, error: evidenceError } = await admin.from("nova_learning_evidence")
      .upsert(snapshots, { onConflict: "signal_type,feedback,reason_code,window_start,window_end" })
      .select("id,signal_type,feedback,reason_code,sample_count,window_start,window_end,created_at");
    if (evidenceError) return json({ authorized: true, error: "Anonymized evidence snapshots could not be saved." }, 503, origin);
    return json({ authorized: true, evidence: evidence || [] }, 200, origin);
  }

  if (body.action === "nova_learning_propose") {
    const changeSummary = String(body.changeSummary || "").trim().slice(0, 500);
    const evidenceIds = Array.isArray(body.evidenceIds) ? [...new Set(body.evidenceIds.filter((value): value is string => typeof value === "string"))].slice(0, 40) : [];
    const containsSensitiveText = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(changeSummary) || /\+?\d[\d\s()-]{8,}\d/.test(changeSummary) || /\b[A-Z]{2}\d{2}[A-Z0-9]{10,}\b/i.test(changeSummary);
    if (changeSummary.length < 10 || containsSensitiveText || !evidenceIds.length || !body.proposal || typeof body.proposal !== "object" || Array.isArray(body.proposal)) {
      return json({ authorized: true, error: "A change summary, anonymized evidence and retrieval proposal are required." }, 400, origin);
    }
    const { data: evidence, error: evidenceError } = await admin.from("nova_learning_evidence")
      .select("id,sample_count,feedback").in("id", evidenceIds);
    if (evidenceError || (evidence || []).length !== evidenceIds.length || evidence.some((item) => item.sample_count < 5) || !evidence.some((item) => item.feedback === "negative")) {
      return json({ authorized: true, error: "Every evidence reference must be an anonymized aggregate with at least five responses, including a negative feedback signal." }, 400, origin);
    }
    const proposalCheck = evaluateNovaRetrievalCandidate(body.proposal);
    if (!("config" in proposalCheck)) return json({ authorized: true, error: "Retrieval candidate configuration is invalid." }, 400, origin);
    const proposalConfig = proposalCheck.config;
    if (!proposalConfig) return json({ authorized: true, error: "Retrieval candidate configuration is invalid." }, 400, origin);
    if (proposalConfig.chunkSize !== NOVA_DEFAULT_RETRIEVAL_CONFIG.chunkSize || proposalConfig.overlap !== NOVA_DEFAULT_RETRIEVAL_CONFIG.overlap || proposalConfig.threshold !== NOVA_DEFAULT_RETRIEVAL_CONFIG.threshold) {
      return json({ authorized: true, error: "Chunk geometry and similarity threshold remain fixed until a complete reindex benchmark is available. Only result count can be tuned." }, 400, origin);
    }
    const candidate = createNovaLearningCandidate({
      id: crypto.randomUUID(), scope: "global_anonymized", changeType: "retrieval",
      evidenceIds, anonymized: true,
    });
    if (!("candidate" in candidate) || !candidate.candidate) return json({ authorized: true, error: "Learning candidate proposal is invalid." }, 400, origin);
    const candidateId = candidate.candidate.id;
    const { data: createdResult, error: createError } = await admin.rpc("nova_create_learning_candidate", {
      p_candidate_id: candidateId, p_actor_id: user.id, p_evidence_ids: evidenceIds,
      p_change_summary: changeSummary, p_proposal: proposalConfig,
    });
    if (createError || !createdResult?.[0]) return json({ authorized: true, error: "Learning candidate could not be created." }, 503, origin);
    const { data: created, error: readCreatedError } = await admin.from("nova_learning_candidates")
      .select("id,scope,change_type,status,version,evidence_ids,anonymized,change_summary,proposal,created_at,updated_at")
      .eq("id", candidateId).single();
    if (readCreatedError || !created) return json({ authorized: true, error: "Learning candidate was created but could not be loaded." }, 503, origin);
    return json({ authorized: true, candidate: created }, 200, origin);
  }

  if (body.action === "nova_learning_evaluate") {
    const candidateId = String(body.candidateId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId)) {
      return json({ authorized: true, error: "A valid learning candidate is required." }, 400, origin);
    }
    const { data: candidate, error: candidateError } = await admin.from("nova_learning_candidates")
      .select("id,status,version,scope,workspace_id,change_type,proposal,anonymized")
      .eq("id", candidateId).eq("scope", "global_anonymized").is("workspace_id", null).eq("anonymized", true).maybeSingle();
    if (candidateError || !candidate) return json({ authorized: true, error: "Anonymized learning candidate was not found." }, 404, origin);
    if (candidate.status !== "proposed" || candidate.change_type !== "retrieval") return json({ authorized: true, error: "Only proposed retrieval candidates can be evaluated." }, 409, origin);
    const offline = evaluateNovaRetrievalCandidate(candidate.proposal || {});
    if (!("config" in offline) || !("baseline" in offline) || !("proposed" in offline)) return json({ authorized: true, error: "Offline retrieval evaluation could not be completed." }, 400, origin);
    const evaluated = evaluateNovaLearningCandidate({ ...candidate, status: "proposed" }, offline);
    if (!("candidate" in evaluated) || !evaluated.candidate?.evaluation) return json({ authorized: true, error: "Learning evaluation did not produce a valid result." }, 409, origin);
    const evaluation = evaluated.candidate.evaluation;
    const { data: saved, error: evaluationError } = await admin.rpc("nova_evaluate_learning_candidate", {
      p_candidate_id: candidateId, p_actor_id: user.id, p_evaluation: evaluation,
    });
    if (evaluationError || !saved?.[0]) return json({ authorized: true, error: "Offline evaluation could not be persisted." }, 503, origin);
    return json({ authorized: true, evaluation: saved[0], metrics: evaluation }, 200, origin);
  }

  if (body.action === "nova_learning_stage") {
    const candidateId = String(body.candidateId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId)) return json({ authorized: true, error: "A valid learning candidate is required." }, 400, origin);
    const { data, error } = await admin.rpc("nova_stage_learning_candidate", { p_candidate_id: candidateId, p_actor_id: user.id, p_rollout_percent: 10 });
    if (error || !data?.[0]) return json({ authorized: true, error: "Only an approved, passing retrieval candidate can be staged." }, 409, origin);
    return json({ authorized: true, stage: data[0] }, 200, origin);
  }

  if (body.action === "nova_learning_rollout") {
    const candidateId = String(body.candidateId || "");
    const rolloutPercent = Number(body.rolloutPercent);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId) || ![10,25,50,100].includes(rolloutPercent)) {
      return json({ authorized: true, error: "A valid candidate and rollout percentage are required." }, 400, origin);
    }
    const { data, error } = await admin.rpc("nova_set_learning_rollout", { p_candidate_id: candidateId, p_actor_id: user.id, p_rollout_percent: rolloutPercent });
    if (error || !data?.[0]) return json({ authorized: true, error: "The retrieval rollout could not be updated." }, 409, origin);
    return json({ authorized: true, rollout: data[0] }, 200, origin);
  }

  if (body.action === "nova_learning_rollback") {
    const candidateId = String(body.candidateId || "");
    const reason = String(body.reason || "").trim().slice(0, 240);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId) || reason.length < 8) {
      return json({ authorized: true, error: "A valid candidate and rollback reason are required." }, 400, origin);
    }
    const { data, error } = await admin.rpc("nova_rollback_learning_candidate", { p_candidate_id: candidateId, p_actor_id: user.id, p_reason: reason });
    if (error || !data?.[0]) return json({ authorized: true, error: "The retrieval candidate could not be rolled back." }, 409, origin);
    return json({ authorized: true, rollback: data[0] }, 200, origin);
  }

  if (body.action === "nova_learning_overview") {
    const [{ data: candidates, error: candidateError }, { count: pendingCount, error: countError }, { count: positiveFeedback, error: positiveError }, { count: negativeFeedback, error: negativeError }] = await Promise.all([
      admin.from("nova_learning_candidates")
        .select("id,scope,change_type,status,version,evidence_ids,anonymized,evaluation,release,change_summary,proposal,created_at,updated_at")
        .eq("scope", "global_anonymized").is("workspace_id", null).eq("anonymized", true)
        .order("updated_at", { ascending: false }).limit(30),
      admin.from("nova_learning_candidates").select("id", { count: "exact", head: true })
        .eq("scope", "global_anonymized").is("workspace_id", null).eq("anonymized", true)
        .in("status", ["proposed", "evaluated"]),
      admin.from("nova_interaction_feedback").select("id", { count: "exact", head: true })
        .eq("feedback", "positive").gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString()),
      admin.from("nova_interaction_feedback").select("id", { count: "exact", head: true })
        .eq("feedback", "negative").gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
    ]);
    if (candidateError || countError || positiveError || negativeError) return json({ authorized: true, error: "Nova learning records are temporarily unavailable." }, 503, origin);
    const { data: evidence, error: evidenceListError } = await admin.from("nova_learning_evidence").select("id,signal_type,feedback,reason_code,sample_count,window_start,window_end,created_at").order("created_at", { ascending: false }).limit(20);
    if (evidenceListError) return json({ authorized: true, error: "Anonymized learning evidence is unavailable." }, 503, origin);
    return json({ authorized: true, learning: {
      candidates: candidates || [], evidence: evidence || [], pendingCount: pendingCount || 0,
      feedbackSignals: { positive30d: (positiveFeedback || 0) >= 5 ? positiveFeedback : 0, negative30d: (negativeFeedback || 0) >= 5 ? negativeFeedback : 0 },
      privacyScope: "Only anonymized aggregate evidence with at least five responses and global retrieval candidates are exposed. Workspace and personal learning records are never shown. Offline evaluation uses synthetic fixtures; staged rollout is owner-controlled and reversible."
    } }, 200, origin);
  }

  if (body.action === "nova_learning_review") {
    const candidateId = String(body.candidateId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId)
      || !["approve", "reject"].includes(String(body.decision || ""))) {
      return json({ authorized: true, error: "A valid candidate and review decision are required." }, 400, origin);
    }
    const { data: reviewed, error: reviewError } = await admin.rpc("nova_review_learning_candidate", {
      p_candidate_id: candidateId, p_actor_id: user.id, p_decision: body.decision,
    });
    if (reviewError || !reviewed?.[0]) {
      const message = String(reviewError?.message || "");
      const status = message.includes("NOT_FOUND") ? 404 : message.includes("NOT_EVALUATED") || message.includes("NOT_PASSED") ? 409 : 503;
      return json({ authorized: true, error: status === 404 ? "Anonymized learning candidate was not found." : status === 409 ? "Candidate is not eligible for this decision." : "Learning review could not be saved." }, status, origin);
    }
    return json({ authorized: true, review: reviewed[0] }, 200, origin);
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
