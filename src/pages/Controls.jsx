import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { runOwnerPublicAvailabilityScan } from "@/lib/owner/publicAvailability";
import OwnerMfaSetup from "@/components/owner/OwnerMfaSetup";
import {
  Activity, AlertTriangle, Bell, BrainCircuit, CircleHelp,
  Database, FileCheck2, FileText, Globe2, Gauge, GitBranch,
  LayoutDashboard, LockKeyhole, Network, Search, Settings2, ShieldCheck,
  Users, Wallet, Workflow, RefreshCw, Wrench, Send, Bot
} from "lucide-react";

const departments = [
  ["Executive Overview", LayoutDashboard],
  ["Live System Health", Activity],
  ["Deep Website Scanner", Search],
  ["Button & Workflow Verification", Workflow],
  ["Invoice & Financial Verification", FileCheck2],
  ["AI Root Cause Detective", BrainCircuit],
  ["AI Repair Engineer (guided)", Wrench],
  ["Security Operations Center", ShieldCheck],
  ["Database Inspector", Database],
  ["API Diagnostics", Network],
  ["Customer Management", Users],
  ["Revenue & Subscription Intelligence", Wallet],
  ["Global Country Operations", Globe2],
  ["Autonomous Global Tax Intelligence (AGTI)", FileText],
  ["Nova AI Monitoring", BrainCircuit],
  ["GitHub & Deployment Center", GitBranch],
  ["Incident Management", AlertTriangle],
  ["Performance Intelligence", Gauge],
  ["Audit Logs", FileText],
  ["Notification Center", Bell],
  ["System Configuration", Settings2]
];

function StatusPill({ status = "Untested" }) {
  const styles = {
    "Verified healthy": "bg-emerald-50 text-emerald-700",
    Degraded: "bg-amber-50 text-amber-800",
    Failed: "bg-rose-50 text-rose-700",
    Untested: "bg-slate-100 text-slate-600",
    Stale: "bg-orange-50 text-orange-700",
    Unavailable: "bg-slate-100 text-slate-500",
    "Not configured": "bg-amber-50 text-amber-700"
  };
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${styles[status] || styles.Untested}`}>{status}</span>;
}

export default function Controls() {
  const [access, setAccess] = useState("checking");
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [publicScan, setPublicScan] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [agtiQueue, setAgtiQueue] = useState(null);
  const [agtiError, setAgtiError] = useState("");
  const [reviewingCandidate, setReviewingCandidate] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");
  const [apiDiagnostics, setApiDiagnostics] = useState(null);
  const [apiDiagnosticsRunning, setApiDiagnosticsRunning] = useState(false);
  const [apiDiagnosticsError, setApiDiagnosticsError] = useState("");
  const [databaseDiagnostics, setDatabaseDiagnostics] = useState(null);
  const [databaseDiagnosticsRunning, setDatabaseDiagnosticsRunning] = useState(false);
  const [databaseDiagnosticsError, setDatabaseDiagnosticsError] = useState("");
  const [securityDiagnostics, setSecurityDiagnostics] = useState(null);
  const [securityDiagnosticsRunning, setSecurityDiagnosticsRunning] = useState(false);
  const [securityDiagnosticsError, setSecurityDiagnosticsError] = useState("");
  const [browserDiagnostics, setBrowserDiagnostics] = useState({ run: null, checks: [] });
  const [browserDiagnosticsError, setBrowserDiagnosticsError] = useState("");
  const [incidentData, setIncidentData] = useState({ incidents: [], openCount: 0, acknowledgedCount: 0, criticalCount: 0 });
  const [incidentError, setIncidentError] = useState("");
  const [incidentActionId, setIncidentActionId] = useState("");
  const [notificationData, setNotificationData] = useState({ notifications: [], unreadCount: 0 });
  const [notificationError, setNotificationError] = useState("");
  const [notificationActionId, setNotificationActionId] = useState("");
  const [auditData, setAuditData] = useState({ events: [], totalCount: 0 });
  const [auditError, setAuditError] = useState("");
  const [novaMonitoring, setNovaMonitoring] = useState(null);
  const [novaMonitoringError, setNovaMonitoringError] = useState("");
  const [novaLearning, setNovaLearning] = useState({ candidates: [], evidence: [], pendingCount: 0, feedbackSignals: { positive30d: 0, negative30d: 0 }, privacyScope: "" });
  const [novaLearningSummary, setNovaLearningSummary] = useState("Improve opted-in document retrieval using anonymized feedback signals.");
  const [novaRetrievalProposal, setNovaRetrievalProposal] = useState({ chunkSize: 800, overlap: 160, topK: 6, threshold: 0.35 });
  const [novaLearningError, setNovaLearningError] = useState("");
  const [novaLearningActionId, setNovaLearningActionId] = useState("");
  const [novaLearningMessage, setNovaLearningMessage] = useState("");
  const [revenueData, setRevenueData] = useState(null);
  const [revenueError, setRevenueError] = useState("");
  const [countryOperations, setCountryOperations] = useState({ run: null, checks: [] });
  const [countryOperationsError, setCountryOperationsError] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [controlsAiInput, setControlsAiInput] = useState("");
  const [controlsAiMessages, setControlsAiMessages] = useState([]);
  const [controlsAiSending, setControlsAiSending] = useState(false);
  const [controlsAiError, setControlsAiError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", { body: { action: "overview" } });
      if (invokeError) throw new Error(invokeError.message || "Owner authorization could not be verified.");
      if (data?.mfaRequired) {
        setAccess("mfa-required");
        setOverview(null);
        return;
      }
      if (!data?.authorized) {
        setAccess("denied");
        setOverview(null);
        return;
      }
      setAccess("allowed");
      setOverview(data.overview || null);
      setBrowserDiagnostics(data.overview?.browserDiagnostics || { run: null, checks: [] });
      setBrowserDiagnosticsError("");
      const { data: countryResponse, error: countryLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "country_operations_overview" } });
      if (countryLoadError || !countryResponse?.authorized) {
        setCountryOperationsError(countryLoadError?.message || "Country operations evidence is unavailable.");
      } else {
        setCountryOperations(countryResponse.countryOperations || { run: null, checks: [] });
        setCountryOperationsError("");
      }
      const { data: revenueResponse, error: revenueLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "revenue_overview" } });
      if (revenueLoadError || !revenueResponse?.authorized) {
        setRevenueError(revenueLoadError?.message || "Revenue ledger overview is unavailable.");
      } else {
        setRevenueData(revenueResponse.revenue || null);
        setRevenueError("");
      }
      const { data: novaResponse, error: novaLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "nova_monitoring_overview" } });
      if (novaLoadError || !novaResponse?.authorized) {
        setNovaMonitoringError(novaLoadError?.message || "Nova telemetry is unavailable.");
      } else {
        setNovaMonitoring(novaResponse.monitoring || null);
        setNovaMonitoringError("");
      }
      const { data: learningResponse, error: learningLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "nova_learning_overview" } });
      if (learningLoadError || !learningResponse?.authorized) {
        setNovaLearningError(learningLoadError?.message || learningResponse?.error || "Nova learning evidence is unavailable.");
      } else {
        setNovaLearning(learningResponse.learning || { candidates: [], pendingCount: 0 });
        setNovaLearningError("");
      }
      const { data: incidentResponse, error: incidentLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "incidents_overview" } });
      if (incidentLoadError || !incidentResponse?.authorized) {
        setIncidentError(incidentLoadError?.message || "Incident history is unavailable.");
      } else {
        setIncidentData(incidentResponse.incidents || { incidents: [], openCount: 0, acknowledgedCount: 0, criticalCount: 0 });
        setIncidentError("");
      }
      const { data: notificationResponse, error: notificationLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "notifications_overview" } });
      if (notificationLoadError || !notificationResponse?.authorized) {
        setNotificationError(notificationLoadError?.message || "Owner notifications are unavailable.");
      } else {
        setNotificationData(notificationResponse.notifications || { notifications: [], unreadCount: 0 });
        setNotificationError("");
      }
      const { data: auditResponse, error: auditLoadError } = await supabase.functions.invoke("owner-controls", { body: { action: "audit_overview" } });
      if (auditLoadError || !auditResponse?.authorized) {
        setAuditError(auditLoadError?.message || "Owner audit history is unavailable.");
      } else {
        setAuditData(auditResponse.audit || { events: [], totalCount: 0 });
        setAuditError("");
      }
      setAgtiError("");
      const { data: queueData, error: queueError } = await supabase.functions.invoke("owner-controls", { body: { action: "agti_review_queue" } });
      if (queueError || !queueData?.authorized) {
        setAgtiError(queueError?.message || "AGTI review evidence is unavailable.");
        setAgtiQueue(null);
      } else {
        setAgtiQueue(queueData.queue || null);
      }
      const { data: apiData, error: apiError } = await supabase.functions.invoke("owner-controls", { body: { action: "api_diagnostics_overview" } });
      if (apiError || !apiData?.authorized) {
        setApiDiagnosticsError(apiError?.message || "API diagnostic history is unavailable.");
      } else {
        setApiDiagnostics(apiData.diagnostics || { run: null, checks: [] });
        setApiDiagnosticsError("");
      }
      const { data: databaseData, error: databaseError } = await supabase.functions.invoke("owner-controls", { body: { action: "database_diagnostics_overview" } });
      if (databaseError || !databaseData?.authorized) {
        setDatabaseDiagnosticsError(databaseError?.message || "Database diagnostic history is unavailable.");
      } else {
        setDatabaseDiagnostics(databaseData.diagnostics || { status: "Untested", checks: [] });
        setDatabaseDiagnosticsError("");
      }
      const { data: browserData, error: browserError } = await supabase.functions.invoke("owner-controls", { body: { action: "browser_diagnostics_overview" } });
      if (browserError || !browserData?.authorized) {
        setBrowserDiagnosticsError(browserError?.message || "Browser scan history is unavailable.");
      } else {
        setBrowserDiagnostics(browserData.diagnostics || { run: null, checks: [] });
        setBrowserDiagnosticsError("");
      }
      const { data: securityData, error: securityError } = await supabase.functions.invoke("owner-controls", { body: { action: "security_diagnostics_overview" } });
      if (securityError || !securityData?.authorized) {
        setSecurityDiagnosticsError(securityError?.message || "Security diagnostic history is unavailable.");
      } else {
        setSecurityDiagnostics(securityData.diagnostics || { status: "Untested" });
        setSecurityDiagnosticsError("");
      }
    } catch (e) {
      setAccess("unavailable");
      setOverview(null);
      setError(e?.message || "Controls service is unavailable.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  const runPublicScan = useCallback(async () => {
    setScanning(true);
    setScanError("");
    try {
      const report = await runOwnerPublicAvailabilityScan({ origin: window.location.origin });
      setPublicScan(report);
    } catch (e) {
      setScanError(e?.message || "Public availability scan failed to start.");
    } finally {
      setScanning(false);
    }
  }, []);

  const runApiDiagnostics = useCallback(async () => {
    setApiDiagnosticsRunning(true);
    setApiDiagnosticsError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", { body: { action: "api_diagnostics" } });
      if (invokeError) throw new Error(invokeError.message || "API diagnostics could not run.");
      if (!data?.authorized || !data?.diagnostics) throw new Error(data?.error || "API diagnostic evidence could not be verified.");
      setApiDiagnostics((current) => ({ ...(current || {}), run: data.diagnostics, checks: data.results || [] }));
      await load();
    } catch (e) {
      setApiDiagnosticsError(e?.message || "API diagnostics failed.");
    } finally {
      setApiDiagnosticsRunning(false);
    }
  }, [load]);

  const runDatabaseDiagnostics = useCallback(async () => {
    setDatabaseDiagnosticsRunning(true);
    setDatabaseDiagnosticsError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", { body: { action: "database_diagnostics" } });
      if (invokeError) throw new Error(invokeError.message || "Database diagnostics could not run.");
      if (!data?.authorized || !data?.diagnostics) throw new Error(data?.error || "Database diagnostic evidence could not be verified.");
      setDatabaseDiagnostics(data.diagnostics);
      await load();
    } catch (e) {
      setDatabaseDiagnosticsError(e?.message || "Database diagnostics failed.");
    } finally {
      setDatabaseDiagnosticsRunning(false);
    }
  }, [load]);

  const runSecurityDiagnostics = useCallback(async () => {
    setSecurityDiagnosticsRunning(true);
    setSecurityDiagnosticsError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", { body: { action: "security_diagnostics" } });
      if (invokeError) throw new Error(invokeError.message || "Security diagnostics could not run.");
      if (!data?.authorized || !data?.diagnostics) throw new Error(data?.error || "Security diagnostic evidence could not be verified.");
      setSecurityDiagnostics(data.diagnostics);
      await load();
    } catch (e) {
      setSecurityDiagnosticsError(e?.message || "Security diagnostics failed.");
    } finally {
      setSecurityDiagnosticsRunning(false);
    }
  }, [load]);

  const updateIncident = useCallback(async (incidentId, decision) => {
    setIncidentActionId(incidentId);
    setIncidentError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", {
        body: { action: "update_incident", incidentId, decision }
      });
      if (invokeError) throw new Error(invokeError.message || "Incident action failed.");
      if (!data?.authorized || !data?.result) throw new Error(data?.error || "Incident action could not be verified.");
      await load();
    } catch (e) {
      setIncidentError(e?.message || "Incident action failed.");
    } finally {
      setIncidentActionId("");
    }
  }, [load]);

  const markNotification = useCallback(async (notificationId, decision) => {
    setNotificationActionId(notificationId);
    setNotificationError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", {
        body: { action: "mark_notification", notificationId, decision }
      });
      if (invokeError) throw new Error(invokeError.message || "Notification action failed.");
      if (!data?.authorized || !data?.result) throw new Error(data?.error || "Notification action could not be verified.");
      await load();
    } catch (e) {
      setNotificationError(e?.message || "Notification action failed.");
    } finally {
      setNotificationActionId("");
    }
  }, [load]);

  const reviewAgtiCandidate = useCallback(async (candidateId, decision) => {
    setReviewingCandidate(candidateId);
    setReviewMessage("");
    setAgtiError("");
    try {
      const note = decision === "approved_for_analysis"
        ? "Acknowledged for legal/tax analysis only. This does not approve or publish a tax rule."
        : "Dismissed by the Platform Owner after review.";
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", {
        body: { action: "agti_review_candidate", candidateId, decision, note }
      });
      if (invokeError) throw new Error(invokeError.message || "AGTI review could not be saved.");
      if (!data?.authorized || !data?.review) throw new Error(data?.error || "AGTI review could not be verified.");
      setReviewMessage(decision === "approved_for_analysis"
        ? "Candidate acknowledged for legal analysis. No tax rule was changed."
        : "Candidate dismissed. No tax rule was changed.");
      await load();
    } catch (e) {
      setAgtiError(e?.message || "AGTI review could not be saved.");
    } finally {
      setReviewingCandidate("");
    }
  }, [load]);


  const refreshNovaLearning = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke("owner-controls", { body: { action: "nova_learning_overview" } });
    if (error || !data?.authorized || !data?.learning) throw new Error(error?.message || data?.error || "Learning records could not be refreshed.");
    setNovaLearning(data.learning);
  }, []);

  const runNovaLearningAction = useCallback(async (action, payload = {}, successMessage = "Learning action completed.") => {
    const actionId = payload.candidateId || action;
    setNovaLearningActionId(actionId);
    setNovaLearningMessage("");
    setNovaLearningError("");
    try {
      const { data, error } = await supabase.functions.invoke("owner-controls", { body: { action, ...payload } });
      if (error || !data?.authorized || data?.error) throw new Error(error?.message || data?.error || "Nova learning action could not be verified.");
      setNovaLearningMessage(successMessage);
      await refreshNovaLearning();
    } catch (e) {
      setNovaLearningError(e?.message || "Nova learning action failed.");
    } finally {
      setNovaLearningActionId("");
    }
  }, [refreshNovaLearning]);

  const reviewNovaLearning = useCallback(async (candidateId, decision) => {
    await runNovaLearningAction("nova_learning_review", { candidateId, decision },
      decision === "approve" ? "Candidate approved. It is not live until staged." : "Candidate rejected.");
  }, [runNovaLearningAction]);


  const sendControlsAiMessage = useCallback(async (event) => {
    event?.preventDefault?.();
    const message = controlsAiInput.trim();
    if (!message || controlsAiSending) return;
    setControlsAiMessages((current) => [...current, { role: "owner", text: message }]);
    setControlsAiInput("");
    setControlsAiSending(true);
    setControlsAiError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls-ai", { body: { message } });
      if (invokeError) throw new Error(invokeError.message || "Controls AI could not be reached.");
      if (!data?.authorized || !data?.reply) throw new Error(data?.error || "Controls AI did not return an analysis.");
      setControlsAiMessages((current) => [...current, { role: "ai", text: data.reply, checkedAt: data.evidenceCheckedAt }]);
    } catch (e) {
      setControlsAiError(e?.message || "Controls AI request failed.");
    } finally {
      setControlsAiSending(false);
    }
  }, [controlsAiInput, controlsAiSending]);

  useEffect(() => { void load(); }, [load]);

  if (access === "checking") return <div className="mx-auto max-w-3xl p-8 text-center text-sm text-slate-500" role="status">Verifying private Platform Owner access…</div>;
  if (access === "mfa-required") return <OwnerMfaSetup onVerified={() => { setAccess("checking"); void load(); }} />;
  if (access !== "allowed") return <main className="mx-auto max-w-xl rounded-2xl border bg-white p-8 text-center shadow-sm">
    <LockKeyhole className="mx-auto h-9 w-9 text-slate-500" />
    <h1 className="mt-4 text-xl font-bold text-slate-900">Controls access unavailable</h1>
    <p className="mt-2 text-sm text-slate-600">{error || "This account is not authorized for Platform Owner controls."}</p>
    <p className="mt-3 text-xs text-slate-500">Access requires the server-verified Platform Owner identity and an MFA-authenticated session (AAL2).</p>
    <button onClick={load} disabled={refreshing} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"><RefreshCw className="h-4 w-4"/>Retry verification</button>
  </main>;

  const lastRun = overview?.lastRunAt ? new Date(overview.lastRunAt).toLocaleString() : "No scan evidence received";
  const agtiSources = agtiQueue?.sources || [];
  const agtiCandidates = agtiQueue?.candidates || [];
  const agtiCountryStats = ["IN", "US", "GB", "AE", "CA", "AU", "SG"].map((country) => {
    const sources = agtiSources.filter((source) => source.countryCode === country);
    const healthy = sources.filter((source) => source.lastCheckedAt && Date.now() - new Date(source.lastCheckedAt).getTime() <= 36 * 60 * 60 * 1000 && !source.lastErrorCode && source.lastHttpStatus >= 200 && source.lastHttpStatus < 400).length;
    return { country, total: sources.length, healthy, pending: agtiCandidates.filter((candidate) => candidate.countryCode === country).length };
  });
  const agtiAllGood = agtiSources.length > 0 && agtiCandidates.length === 0 && agtiSources.every((source) => source.lastCheckedAt && Date.now() - new Date(source.lastCheckedAt).getTime() <= 36 * 60 * 60 * 1000 && (!source.lastChangedAt || Date.now() - new Date(source.lastChangedAt).getTime() > 24 * 60 * 60 * 1000) && !source.lastErrorCode && source.lastHttpStatus >= 200 && source.lastHttpStatus < 400);
  return <main className="space-y-6">
    <header className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-slate-950 via-blue-950 to-blue-900 px-5 py-7 text-white md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.18em] text-blue-200">PLIVEX / PRIVATE COMPANY OPERATIONS</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Controls</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-200">One private place to inspect platform quality, security, operations and business health.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={runPublicScan} disabled={scanning} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-50 disabled:opacity-60"><Search className={`h-4 w-4 ${scanning ? "animate-pulse" : ""}`}/>{scanning ? "Scanning…" : "Run public scan"}</button>
            <button onClick={runApiDiagnostics} disabled={apiDiagnosticsRunning} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600 disabled:opacity-60"><Network className={`h-4 w-4 ${apiDiagnosticsRunning ? "animate-pulse" : ""}`}/>{apiDiagnosticsRunning ? "Testing APIs…" : "Run API diagnostics"}</button>
            <button onClick={runDatabaseDiagnostics} disabled={databaseDiagnosticsRunning} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-60"><Database className={`h-4 w-4 ${databaseDiagnosticsRunning ? "animate-pulse" : ""}`}/>{databaseDiagnosticsRunning ? "Checking database…" : "Run DB diagnostics"}</button>
            <button onClick={runSecurityDiagnostics} disabled={securityDiagnosticsRunning} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-60"><ShieldCheck className={`h-4 w-4 ${securityDiagnosticsRunning ? "animate-pulse" : ""}`}/>{securityDiagnosticsRunning ? "Auditing security…" : "Run security audit"}</button>
            <button onClick={load} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}/>Refresh access</button>
          </div>
        </div>
      </div>
      <div className="grid gap-4 px-5 py-5 sm:grid-cols-3 md:px-8">
        <div><p className="text-xs text-slate-500">Monitoring state</p><p className="mt-1 text-lg font-bold text-slate-900">{overview?.monitoringEnabled ? "Enabled" : overview?.evidenceConnected ? "Waiting for first scan" : "Not configured"}</p></div>
        <div><p className="text-xs text-slate-500">Latest evidence</p><p className="mt-1 text-sm font-semibold text-slate-900">{lastRun}</p></div>
        <div><p className="text-xs text-slate-500">Open incidents</p><p className="mt-1 text-lg font-bold text-slate-900">{Number.isInteger(overview?.openIncidents) ? overview.openIncidents : "Not available"}</p></div>
      </div>
    </header>

    <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm leading-6 text-sky-950">
      <strong>Monitoring boundary:</strong> {overview?.evidenceConnected ? "Scheduled GitHub Actions public HTTP reports are connected to the private evidence store." : "Persistent evidence storage is not configured yet. After the documented migration and GitHub OIDC-authenticated Edge Function deployment, scheduled reports will appear here."} The browser scan runs on demand and is session-only. All other modules remain Untested until their own evidence collectors are implemented.
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Public website availability</h2>
          <p className="mt-1 text-xs text-slate-500">A live, read-only scan from this browser. It does not test authenticated or financial workflows.</p>
        </div>
        {publicScan && <span className="text-xs text-slate-500">Checked {new Date(publicScan.checkedAt).toLocaleString()}</span>}
      </div>
      {scanError && <p role="alert" className="mt-3 text-sm text-rose-700">{scanError}</p>}
      {!publicScan && <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No browser scan has been run in this session.</p>}
      {publicScan && <>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Routes checked</p><p className="mt-1 text-xl font-bold text-slate-900">{publicScan.results.length}</p></div>
          <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Passed</p><p className="mt-1 text-xl font-bold text-emerald-800">{publicScan.results.filter((item) => item.status === "passed").length}</p></div>
          <div className="rounded-xl bg-rose-50 p-3"><p className="text-xs text-rose-700">Failed</p><p className="mt-1 text-xl font-bold text-rose-800">{publicScan.results.filter((item) => item.status === "failed").length}</p></div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead><tr className="border-b text-xs text-slate-500"><th className="py-2 font-semibold">Route</th><th className="py-2 font-semibold">Result</th><th className="py-2 text-right font-semibold">Latency</th></tr></thead>
            <tbody>{publicScan.results.map((item) => <tr key={item.path} className="border-b last:border-0"><td className="py-2.5 font-medium text-slate-700">{item.path}</td><td className="py-2.5"><StatusPill status={item.status === "passed" ? "Verified healthy" : "Failed"}/></td><td className="py-2.5 text-right tabular-nums text-slate-600">{item.durationMs} ms</td></tr>)}</tbody>
          </table>
        </div>
        <p className="mt-3 text-xs leading-5 text-amber-700">This is a browser-triggered availability check only. It does not verify visual rendering, buttons, login flows, invoices, payments, database integrity, tenant isolation or Nova AI. Results are not persisted and expire when this page session ends.</p>
      </>}
    </section>


    <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Protected API authentication diagnostics</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">Six production Edge Function endpoints are probed with the public API key but without a user bearer token. They must reject the request before business logic can run.</p>
        </div>
        <StatusPill status={apiDiagnostics?.run?.status || "Untested"}/>
      </div>
      {apiDiagnosticsError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{apiDiagnosticsError}</p>}
      {apiDiagnostics?.run ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Last checked</p><p className="mt-1 text-sm font-semibold text-slate-900">{new Date(apiDiagnostics.run.checkedAt).toLocaleString()}</p></div>
          <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Rejected correctly</p><p className="mt-1 text-xl font-bold text-emerald-900">{apiDiagnostics.run.passedCount ?? apiDiagnostics.checks.filter((item) => item.status === "passed").length}</p></div>
          <div className="rounded-xl bg-rose-50 p-3"><p className="text-xs text-rose-700">Unexpected</p><p className="mt-1 text-xl font-bold text-rose-900">{apiDiagnostics.run.failedCount ?? apiDiagnostics.checks.filter((item) => item.status === "failed").length}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Endpoints</p><p className="mt-1 text-xl font-bold text-slate-900">{apiDiagnostics.run.resultCount ?? apiDiagnostics.checks.length}</p></div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead><tr className="border-b text-xs text-slate-500"><th className="py-2">Edge Function</th><th className="py-2">Auth boundary</th><th className="py-2">HTTP</th><th className="py-2 text-right">Latency</th></tr></thead>
            <tbody>{apiDiagnostics.checks.map((item) => <tr key={item.functionName} className="border-b last:border-0">
              <td className="py-2.5 font-medium text-slate-700">{item.functionName}</td>
              <td className="py-2.5"><StatusPill status={item.status === "passed" ? "Verified healthy" : "Failed"}/></td>
              <td className="py-2.5 text-slate-600">{item.httpStatus ?? "—"}</td>
              <td className="py-2.5 text-right tabular-nums text-slate-600">{item.durationMs} ms</td>
            </tr>)}</tbody>
          </table>
        </div>
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No persisted API diagnostic run is available yet. Run the diagnostic to create evidence.</p>}
      <p className="mt-3 text-xs leading-5 text-amber-700">Scope limitation: this verifies unauthenticated access rejection only. It does not prove that valid customer sessions can complete invoice, payment or other business operations.</p>
    </section>



    <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold text-slate-900">Global Country Operations · seven-country regression</h2><p className="mt-1 text-xs text-slate-500">Daily deterministic checks for workspace currencies, supported standard-rate rules, Canadian provincial components and deliberate jurisdiction guards.</p></div>
        <StatusPill status={countryOperations?.run?.status || "Untested"}/>
      </div>
      {countryOperationsError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{countryOperationsError}</p>}
      {countryOperations?.run ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Last checked</p><p className="mt-1 text-sm font-semibold text-slate-900">{new Date(countryOperations.run.checkedAt).toLocaleString()}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Regression checks</p><p className="mt-1 text-xl font-bold text-slate-900">{countryOperations.run.passedCount}/{countryOperations.run.resultCount}</p><p className="mt-1 text-xs text-slate-500">{countryOperations.run.failedCount} failed</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Restricted capabilities</p><p className="mt-1 text-xl font-bold text-amber-700">{countryOperations.run.restrictedCount}</p><p className="mt-1 text-xs text-slate-500">Deliberate tax jurisdiction guards</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Tax registry</p><p className="mt-1 text-sm font-semibold text-slate-900">{countryOperations.run.registryVersion}</p><p className="mt-1 text-xs text-slate-500">Deterministic regression version</p></div>
        </div>
        <div className="mt-4 rounded-xl border border-slate-200 p-3">
          <h3 className="text-sm font-semibold text-slate-800">Workspace currency matrix</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{["IN","US","GB","AE","CA","AU","SG"].map((country)=>{const check=(countryOperations.checks||[]).find((item)=>item.country===country && item.checkKey==="workspace_currency");return <div key={country} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="font-semibold text-slate-800">{country}</span><span className="font-mono text-slate-700">{check?.actual || "Untested"}</span><StatusPill status={check?.status==="passed"?"Verified healthy":check?.status==="failed"?"Failed":"Untested"}/></div>})}</div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3"><h3 className="text-sm font-semibold text-slate-800">Supported standard-rate rule checks</h3><div className="mt-2 space-y-2">{(countryOperations.checks||[]).filter((item)=>item.checkKey==="standard_rate_bps").map((item)=><div key={item.country} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="font-semibold text-slate-800">{item.country}</span><span className="text-slate-600">{item.actual} bps</span><StatusPill status={item.status==="passed"?"Verified healthy":"Failed"}/></div>)}</div><p className="mt-2 text-xs text-slate-500">Rates shown here are regression fixtures, not a replacement for current official tax-law review.</p></div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3"><h3 className="text-sm font-semibold text-amber-900">Issuance and jurisdiction restrictions</h3><div className="mt-2 space-y-2">{(countryOperations.checks||[]).filter((item)=>item.classification==="restricted").map((item,index)=><div key={item.country+item.checkKey+index} className="rounded-lg border border-amber-100 bg-white p-2 text-xs"><p className="font-semibold text-slate-800">{item.country} · {item.checkKey.replaceAll("_"," ")}</p><p className="mt-1 text-slate-600">Expected: {item.expected} · Actual: {item.actual}</p></div>)}</div></div>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">{countryOperations.run.limitation || "Tax regression is not legal approval."} AGTI official-source monitoring and tax-rule publication remain separate owner-review workflows.</p>
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No seven-country regression report has been persisted yet. The daily GitHub workflow will populate this panel.</p>}
    </section>
\n    <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Database Inspector · read-only diagnostics</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">Checks database connectivity, applied migration tracking, connection capacity and RLS configuration on twelve core invoice/workspace tables. No customer rows are read or changed.</p>
        </div>
        <StatusPill status={databaseDiagnostics?.status || "Untested"}/>
      </div>
      {databaseDiagnosticsError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{databaseDiagnosticsError}</p>}
      {databaseDiagnostics?.checkedAt ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Last checked</p><p className="mt-1 text-sm font-semibold text-slate-900">{new Date(databaseDiagnostics.checkedAt).toLocaleString()}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Database size</p><p className="mt-1 text-xl font-bold text-slate-900">{(Number(databaseDiagnostics.database?.sizeBytes || 0) / 1048576).toFixed(2)} MB</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Connections</p><p className="mt-1 text-xl font-bold text-slate-900">{databaseDiagnostics.database?.activeConnections ?? "—"} / {databaseDiagnostics.database?.maxConnections ?? "—"}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Applied migrations</p><p className="mt-1 text-xl font-bold text-slate-900">{databaseDiagnostics.migrations?.count ?? "—"}</p><p className="mt-1 text-[11px] text-slate-500">Latest: {databaseDiagnostics.migrations?.latestVersion || "Unavailable"}</p></div>
        </div>
        <div className="mt-4 space-y-2">
          {(databaseDiagnostics.checks || []).map((check) => <div key={check.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3">
            <div><p className="text-sm font-semibold text-slate-800">{check.key}</p><p className="mt-1 text-xs text-slate-500">{check.summary}</p></div>
            <StatusPill status={check.status}/>
          </div>)}
        </div>
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">Core table RLS inventory</h3><span className="text-xs text-slate-500">{databaseDiagnostics.tenantTableRls?.verifiedTables ?? 0} / {databaseDiagnostics.tenantTableRls?.expectedTables ?? 12} enabled</span></div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(databaseDiagnostics.tenantTableRls?.inventory || []).map((item) => <div key={item.schema + "." + item.table} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
              <span className="font-mono text-slate-700">{item.schema}.{item.table}</span>
              <StatusPill status={item.exists && item.rlsEnabled ? "Verified healthy" : "Failed"}/>
            </div>)}
          </div>
        </div>
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No persisted database diagnostic run is available yet. Run the read-only diagnostic to create evidence.</p>}
      <p className="mt-3 text-xs leading-5 text-amber-700">RLS being enabled is only a configuration check. It does not prove that every policy prevents cross-workspace access; tenant-isolation testing remains a separate acceptance requirement.</p>
    </section>


    <section className="rounded-2xl border border-rose-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Security Operations Center · read-only audit</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">Inspects direct anon/authenticated table privileges where RLS is disabled, and exposed SECURITY DEFINER functions without an explicit search_path. It never edits policies or database objects.</p>
        </div>
        <StatusPill status={securityDiagnostics?.status || "Untested"}/>
      </div>
      {securityDiagnosticsError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{securityDiagnosticsError}</p>}
      {securityDiagnostics?.checkedAt ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Last checked</p><p className="mt-1 text-sm font-semibold text-slate-900">{new Date(securityDiagnostics.checkedAt).toLocaleString()}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Tables without RLS</p><p className="mt-1 text-xl font-bold text-slate-900">{securityDiagnostics.summary?.exposedTablesWithoutRls ?? 0}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Exposed definer functions</p><p className="mt-1 text-xl font-bold text-slate-900">{securityDiagnostics.summary?.exposedSecurityDefinerFunctions ?? 0}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Missing search_path</p><p className="mt-1 text-xl font-bold text-slate-900">{securityDiagnostics.summary?.securityDefinerFunctionsWithoutSearchPath ?? 0}</p></div>
        </div>
        {(securityDiagnostics.exposedTablesWithoutRls || []).length > 0 && <div className="mt-4"><h3 className="text-sm font-semibold text-rose-800">Tables requiring review</h3><div className="mt-2 space-y-2">{securityDiagnostics.exposedTablesWithoutRls.map((item) => <div key={item.schema + "." + item.table} className="rounded-lg border border-rose-100 bg-rose-50 p-3"><p className="font-mono text-xs font-semibold text-rose-900">{item.schema}.{item.table}</p><p className="mt-1 text-xs text-rose-800">RLS disabled · review direct browser-role privileges before changing access</p></div>)}</div></div>}
        {(securityDiagnostics.exposedSecurityDefinerFunctions || []).length > 0 && <div className="mt-4"><h3 className="text-sm font-semibold text-amber-800">Exposed SECURITY DEFINER functions</h3><div className="mt-2 space-y-2">{securityDiagnostics.exposedSecurityDefinerFunctions.map((item, index) => <div key={item.schema + "." + item.function + index} className="rounded-lg border border-amber-100 bg-amber-50 p-3"><p className="font-mono text-xs font-semibold text-amber-900">{item.schema}.{item.function}</p><p className="mt-1 text-xs text-amber-800">{item.hasSearchPath ? "Explicit search_path configured" : "Missing explicit search_path"} · review execute grants and function hardening</p></div>)}</div></div>}
        {!(securityDiagnostics.exposedTablesWithoutRls || []).length && !(securityDiagnostics.exposedSecurityDefinerFunctions || []).length && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">No findings in the checks covered by this audit.</p>}
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No persisted security audit is available yet. Run the audit to create evidence.</p>}
      <p className="mt-3 text-xs leading-5 text-amber-700">This is a targeted configuration audit, not a full penetration test. Findings are evidence for owner review; no automatic security changes are made.</p>
    </section>


    <section className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Scheduled browser rendering · desktop + mobile</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">Hourly Chromium checks of nine public routes at desktop and mobile viewport sizes. Records route rendering, title/body visibility, page errors, failed assets and horizontal overflow. No customer login or write actions are performed.</p>
        </div>
        <StatusPill status={browserDiagnostics?.run?.status || "Untested"}/>
      </div>
      {browserDiagnosticsError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{browserDiagnosticsError}</p>}
      {browserDiagnostics?.run ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Last checked</p><p className="mt-1 text-sm font-semibold text-slate-900">{new Date(browserDiagnostics.run.checkedAt).toLocaleString()}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Passed</p><p className="mt-1 text-xl font-bold text-emerald-700">{browserDiagnostics.run.passedCount}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Failed</p><p className="mt-1 text-xl font-bold text-rose-700">{browserDiagnostics.run.failedCount}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Coverage</p><p className="mt-1 text-xl font-bold text-slate-900">{browserDiagnostics.run.resultCount}/18</p></div>
        </div>
        <div className="mt-4 max-h-80 overflow-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Route</th><th className="px-3 py-2">Viewport</th><th className="px-3 py-2">Result</th><th className="px-3 py-2">HTTP</th><th className="px-3 py-2">Page errors</th><th className="px-3 py-2">Failed assets</th><th className="px-3 py-2">Overflow</th></tr></thead>
            <tbody>{(browserDiagnostics.checks || []).map((check) => <tr key={check.path + check.viewport} className="border-t border-slate-100"><td className="px-3 py-2 font-mono text-slate-700">{check.path}</td><td className="px-3 py-2 text-slate-600">{check.viewport}</td><td className="px-3 py-2"><StatusPill status={check.status === "passed" ? "Verified healthy" : "Failed"}/></td><td className="px-3 py-2 tabular-nums text-slate-600">{check.httpStatus}</td><td className="px-3 py-2 tabular-nums text-slate-600">{check.pageErrors}</td><td className="px-3 py-2 tabular-nums text-slate-600">{check.failedAssets}</td><td className="px-3 py-2 text-slate-600">{check.horizontalOverflow ? "Yes" : "No"}</td></tr>)}</tbody>
          </table>
        </div>
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No scheduled browser run has been persisted yet. The hourly workflow will populate this panel after its first successful run.</p>}
    </section>
\n


    <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold text-slate-900">Revenue &amp; Subscription Intelligence</h2><p className="mt-1 text-xs text-slate-500">Read-only aggregates from subscription and verified payment ledgers. No account or transaction identifiers are exposed.</p></div>
        <StatusPill status={revenueData?.status || "Untested"}/>
      </div>
      {revenueError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{revenueError}</p>}
      {revenueData ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Active subscriptions</p><p className="mt-1 text-xl font-bold text-slate-900">{revenueData.summary?.activeSubscriptions ?? 0}</p><p className="mt-1 text-xs text-slate-500">{revenueData.summary?.activeSubscriptions ?? 0} active · {revenueData.summary?.createdSubscriptions ?? 0} pending</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Payment events</p><p className="mt-1 text-xl font-bold text-slate-900">{revenueData.summary?.paymentEvents ?? 0}</p><p className="mt-1 text-xs text-slate-500">{revenueData.summary?.appliedPayments ?? 0} applied</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Failed payment events</p><p className="mt-1 text-xl font-bold text-amber-700">{revenueData.summary?.failedPayments ?? 0}</p><p className="mt-1 text-xs text-slate-500">Payment attempts, not necessarily lost revenue</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Integrity findings</p><p className="mt-1 text-xl font-bold text-rose-700">{(revenueData.summary?.tamperedPayments ?? 0)+(revenueData.summary?.tamperedSubscriptions ?? 0)}</p><p className="mt-1 text-xs text-slate-500">{revenueData.summary?.unverifiedAppliedPayments ?? 0} applied without verified signature</p></div>
        </div>
        <div className="mt-4 rounded-xl border border-slate-200 p-3">
          <h3 className="text-sm font-semibold text-slate-800">Subscriptions by plan, status and currency</h3>
          {revenueData.subscriptionGroups?.length ? <div className="mt-2 overflow-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Status</th><th className="px-3 py-2">Tier</th><th className="px-3 py-2">Country</th><th className="px-3 py-2">Currency</th><th className="px-3 py-2">Billing period</th><th className="px-3 py-2">Count</th><th className="px-3 py-2">Recorded amount</th></tr></thead><tbody>{revenueData.subscriptionGroups.map((item,index)=><tr key={[item.status,item.tier,item.countryCode,item.currency,item.billingPeriod,index].join(":")} className="border-t border-slate-100"><td className="px-3 py-2 text-slate-700">{item.status}</td><td className="px-3 py-2 text-slate-700">{item.tier}</td><td className="px-3 py-2 text-slate-600">{item.countryCode || "Legacy / unknown"}</td><td className="px-3 py-2 font-semibold text-slate-800">{item.currency || "Unknown"}</td><td className="px-3 py-2 text-slate-600">{item.billingPeriod || "Unspecified"}</td><td className="px-3 py-2 tabular-nums text-slate-700">{item.count}</td><td className="px-3 py-2 tabular-nums text-slate-700">{item.amountMajor ?? "—"} {item.currency || ""}</td></tr>)}</tbody></table></div> : <p className="mt-2 text-xs text-slate-500">No subscription records are available.</p>}
        </div>
        <div className="mt-4 rounded-xl border border-slate-200 p-3">
          <h3 className="text-sm font-semibold text-slate-800">Applied payments · ledger by provider and outcome</h3>
          {revenueData.paymentGroups?.length ? <div className="mt-2 overflow-auto"><table className="w-full min-w-[600px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Provider</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Country</th><th className="px-3 py-2">Currency</th><th className="px-3 py-2">Events</th><th className="px-3 py-2">Applied amount</th><th className="px-3 py-2">Signature verified</th></tr></thead><tbody>{revenueData.paymentGroups.map((item,index)=><tr key={[item.provider,item.outcome,item.countryCode,item.currency,index].join(":")} className="border-t border-slate-100"><td className="px-3 py-2 text-slate-700">{item.provider}</td><td className="px-3 py-2 text-slate-700">{item.outcome}</td><td className="px-3 py-2 text-slate-600">{item.countryCode || "Legacy / unknown"}</td><td className="px-3 py-2 font-semibold text-slate-800">{item.currency || "Unknown"}</td><td className="px-3 py-2 tabular-nums text-slate-700">{item.count}</td><td className="px-3 py-2 tabular-nums text-slate-700">{item.appliedAmountMajor ?? "—"} {item.currency || ""}</td><td className="px-3 py-2 text-slate-600">{item.hashVerifiedCount ?? 0} / {item.hashUnverifiedCount ?? 0} unverified</td></tr>)}</tbody></table></div> : <p className="mt-2 text-xs text-slate-500">No payment ledger records are available.</p>}
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">Accounting note: Amounts are grouped by currency and are never added across currencies. Active subscription amounts remain separated by billing period. No MRR/ARR conversion is inferred and no exchange rate is applied.</p>
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Revenue overview evidence has not been loaded.</p>}
    </section>
\n    <section className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold text-slate-900">Nova AI Monitoring</h2><p className="mt-1 text-xs text-slate-500">Aggregated request reliability, SLO alerts and scheduled-task health. No customer message content is read.</p></div>
        <StatusPill status={novaMonitoring?.status || "Untested"}/>
      </div>
      {novaMonitoringError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{novaMonitoringError}</p>}
      {novaMonitoring ? <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Requests · 24 hours</p><p className="mt-1 text-xl font-bold text-slate-900">{novaMonitoring.requests24h?.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">{novaMonitoring.requests24h?.errors ?? 0} HTTP errors</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Average / p95 latency</p><p className="mt-1 text-xl font-bold text-slate-900">{novaMonitoring.requests24h?.averageDurationMs ?? "—"} ms</p><p className="mt-1 text-xs text-slate-500">p95 {novaMonitoring.requests24h?.p95DurationMs ?? "—"} ms</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">SLO alerts · 24 hours</p><p className="mt-1 text-xl font-bold text-amber-700">{novaMonitoring.sloAlerts24h?.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">Latest {novaMonitoring.sloAlerts24h?.latestAt ? new Date(novaMonitoring.sloAlerts24h.latestAt).toLocaleString() : "—"}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Scheduled tasks</p><p className="mt-1 text-xl font-bold text-slate-900">{novaMonitoring.scheduledTasks?.enabled ?? 0} enabled</p><p className="mt-1 text-xs text-slate-500">{novaMonitoring.scheduledTasks?.overdue ?? 0} overdue · {novaMonitoring.scheduledTasks?.failed ?? 0} failed</p></div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3"><h3 className="text-sm font-semibold text-slate-800">Provider / model breakdown · 7 days</h3>{novaMonitoring.providerBreakdown7d?.length ? <div className="mt-2 space-y-2">{novaMonitoring.providerBreakdown7d.map((item,index) => <div key={item.provider+item.model+item.requestClass+index} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 text-xs"><div className="min-w-0"><p className="font-semibold text-slate-800">{item.provider || "Unknown"} · {item.model || "Unspecified"}</p><p className="text-slate-500">{item.requestClass || "Other"}</p></div><div className="shrink-0 text-right"><p className="font-semibold text-slate-800">{item.requests} requests</p><p className="text-slate-500">{item.errors} errors · {item.avgDurationMs ?? "—"} ms avg</p></div></div>)}</div> : <p className="mt-2 text-xs text-slate-500">No provider metrics in the last seven days.</p>}</div>
          <div className="rounded-xl border border-slate-200 p-3"><h3 className="text-sm font-semibold text-slate-800">SLO alert breakdown · 7 days</h3>{novaMonitoring.sloBreakdown7d?.length ? <div className="mt-2 space-y-2">{novaMonitoring.sloBreakdown7d.map((item,index) => <div key={item.provider+item.requestClass+index} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 text-xs"><div><p className="font-semibold text-slate-800">{item.provider || "Unknown"}</p><p className="text-slate-500">{item.requestClass || "Other"}</p></div><div className="text-right"><p className="font-semibold text-amber-700">{item.alerts} alerts</p><p className="text-slate-500">{new Date(item.latestAt).toLocaleString()}</p></div></div>)}</div> : <p className="mt-2 text-xs text-slate-500">No SLO alert events in the last seven days.</p>}</div>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">Privacy scope: Prompts and message content are excluded. The monitor reads aggregated request metadata, provider/model labels, latency, SLO events and scheduled-task status only. No model calls are made by this diagnostic.</p>
      </> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Nova monitoring evidence has not been loaded.</p>}
    </section>
\n
    <section className="rounded-2xl border border-violet-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold text-slate-900">Nova Learning Center</h2><p className="mt-1 text-xs text-slate-500">Private Platform Owner learning governance. Only anonymized global feedback aggregates and retrieval candidates appear here.</p></div>
        <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-800">{novaLearning.pendingCount || 0} pending</span>
      </div>
      {novaLearningError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{novaLearningError}</p>}
      {novaLearning.feedbackSignals && <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Helpful responses · 30 days</p><p className="mt-1 text-xl font-bold text-emerald-700">{novaLearning.feedbackSignals.positive30d}</p></div>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Needs improvement · 30 days</p><p className="mt-1 text-xl font-bold text-amber-700">{novaLearning.feedbackSignals.negative30d}</p></div>
      </div>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_observe", {}, "Anonymized feedback aggregates refreshed. Signals below five responses are withheld.")} className="rounded-lg border border-violet-300 px-3 py-2 text-xs font-semibold text-violet-800 disabled:opacity-50">{novaLearningActionId==="nova_learning_observe"?"Collecting…":"Capture anonymized signals"}</button>
      </div>
      {novaLearning.evidence?.length > 0 && <div className="mt-3 rounded-xl border border-slate-200 p-3">
        <p className="text-xs font-semibold text-slate-700">Anonymized evidence snapshots (minimum 5 responses)</p>
        <div className="mt-2 flex flex-wrap gap-2">{novaLearning.evidence.map((item) => <span key={item.id} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">{item.feedback} · {item.reason_code} · n={item.sample_count}</span>)}</div>
      </div>}
      <div className="mt-4 rounded-xl border border-slate-200 p-3">
        <p className="text-sm font-semibold text-slate-900">Propose retrieval improvement</p>
        <p className="mt-1 text-xs text-slate-500">Only anonymized aggregate evidence is used. The candidate is evaluated offline before owner approval and staged rollout.</p>
        <textarea value={novaLearningSummary} onChange={(event) => setNovaLearningSummary(event.target.value.slice(0,500))} maxLength={500} rows={2} className="mt-3 w-full rounded-lg border border-slate-300 p-2 text-sm" placeholder="Describe the retrieval improvement (no customer data)."/>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="text-xs text-slate-600">Chunk size<input type="number" min="400" max="1200" step="50" value={novaRetrievalProposal.chunkSize} onChange={(event)=>setNovaRetrievalProposal(current=>({...current,chunkSize:Number(event.target.value)}))} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"/></label>
          <label className="text-xs text-slate-600">Overlap<input type="number" min="0" max="1199" step="20" value={novaRetrievalProposal.overlap} onChange={(event)=>setNovaRetrievalProposal(current=>({...current,overlap:Number(event.target.value)}))} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"/></label>
          <label className="text-xs text-slate-600">Top results<input type="number" min="1" max="10" value={novaRetrievalProposal.topK} onChange={(event)=>setNovaRetrievalProposal(current=>({...current,topK:Number(event.target.value)}))} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"/></label>
          <label className="text-xs text-slate-600">Match threshold<input type="number" min="0.2" max="0.8" step="0.05" value={novaRetrievalProposal.threshold} onChange={(event)=>setNovaRetrievalProposal(current=>({...current,threshold:Number(event.target.value)}))} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"/></label>
        </div>
        <button type="button" disabled={!!novaLearningActionId || !novaLearning.evidence?.length || novaLearningSummary.trim().length<10} onClick={() => runNovaLearningAction("nova_learning_propose", { changeSummary:novaLearningSummary, evidenceIds:novaLearning.evidence.map((item)=>item.id), proposal:novaRetrievalProposal }, "Anonymized retrieval candidate created. Run its offline evaluation next.")} className="mt-3 rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{novaLearningActionId==="nova_learning_propose"?"Saving…":"Create retrieval candidate"}</button>
      </div>
      {novaLearningMessage && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{novaLearningMessage}</p>}
      {novaLearning.candidates?.length ? <div className="mt-4 space-y-3">{novaLearning.candidates.map((candidate) => <div key={candidate.id} className="rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-sm font-semibold text-slate-900">{candidate.change_type.replaceAll("_"," ")} · v{candidate.version}</p><p className="mt-1 text-xs text-slate-700">{candidate.change_summary}</p><p className="mt-1 text-xs text-slate-500">{candidate.status} · {candidate.evidence_ids?.length || 0} anonymized evidence references · updated {new Date(candidate.updated_at).toLocaleString()}</p></div>
          <StatusPill status={candidate.evaluation?.passed === true ? "Verified healthy" : candidate.status === "rejected" || candidate.status === "rolled_back" ? "Failed" : candidate.status}/>
        </div>
        {candidate.evaluation && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {["quality","grounding","safety"].map((metric) => <div key={metric} className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] uppercase text-slate-500">{metric}</p><p className="mt-1 text-xs font-semibold text-slate-800">{Math.round((candidate.evaluation.proposed?.[metric] ?? 0)*100)}% proposed</p><p className="text-[10px] text-slate-500">{Math.round((candidate.evaluation.baseline?.[metric] ?? 0)*100)}% baseline</p></div>)}
          <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] uppercase text-slate-500">Offline cases</p><p className="mt-1 text-xs font-semibold text-slate-800">{candidate.evaluation.caseCount || 0}</p><p className="text-[10px] text-slate-500">{candidate.evaluation.adversarialPassed ? "Adversarial passed" : "Adversarial not passed"} · {candidate.evaluation.workspaceIsolationPassed ? "Isolation passed" : "Isolation failed"}</p></div>
        </div>}
        <div className="mt-3 flex flex-wrap gap-2">
          {candidate.status === "proposed" && <button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_evaluate",{candidateId:candidate.id},"Offline retrieval evaluation completed.")} className="rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Evaluate offline</button>}
          {candidate.status === "evaluated" && <><button type="button" disabled={!!novaLearningActionId || candidate.evaluation?.passed!==true} onClick={() => reviewNovaLearning(candidate.id,"approve")} className="rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve</button><button type="button" disabled={!!novaLearningActionId} onClick={() => reviewNovaLearning(candidate.id,"reject")} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">Reject</button></>}
          {candidate.status === "approved" && <button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_stage",{candidateId:candidate.id},"Candidate staged for a 10% workspace cohort.")} className="rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Stage at 10%</button>}
          {candidate.status === "staged" && <><button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_rollout",{candidateId:candidate.id,rolloutPercent:50},"Retrieval candidate rollout increased to 50%.")} className="rounded-lg border border-violet-300 px-3 py-2 text-xs font-semibold text-violet-800 disabled:opacity-50">Increase to 50%</button><button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_rollout",{candidateId:candidate.id,rolloutPercent:100},"Retrieval candidate is now active for all workspaces.")} className="rounded-lg border border-violet-300 px-3 py-2 text-xs font-semibold text-violet-800 disabled:opacity-50">Roll out 100%</button><button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_rollback",{candidateId:candidate.id,reason:"Owner rollback after staged monitoring."},"Retrieval candidate rolled back.")} className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Rollback</button></>}
          {candidate.status === "released" && <button type="button" disabled={!!novaLearningActionId} onClick={() => runNovaLearningAction("nova_learning_rollback",{candidateId:candidate.id,reason:"Owner rollback after release monitoring."},"Released retrieval candidate rolled back to the previous configuration.")} className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Rollback</button>}
        </div>
      </div>)}</div> : !novaLearningError ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No anonymized global retrieval candidates yet. Capture enough feedback signals to propose one.</p> : null}
      <p className="mt-3 text-xs leading-5 text-slate-500">{novaLearning.privacyScope || "Signals are aggregated across workspaces only when at least five responses exist. Evaluation is offline; owner approval and staged cohort rollout are required. Rollback restores the previous active retrieval configuration."}</p>
    </section>

    <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold text-slate-900">Incident Management</h2><p className="mt-1 text-xs text-slate-500">Deduplicated production incidents from connected availability monitors. Owner actions are audited.</p></div>
        <div className="flex gap-2 text-xs"><span className="rounded-lg bg-rose-50 px-2 py-1 text-rose-700">{incidentData.criticalCount || 0} critical</span><span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">{incidentData.openCount || 0} open</span><span className="rounded-lg bg-slate-100 px-2 py-1 text-slate-700">{incidentData.acknowledgedCount || 0} acknowledged</span></div>
      </div>
      {incidentError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{incidentError}</p>}
      {incidentData.incidents?.length ? <div className="mt-4 space-y-3">{incidentData.incidents.map((incident) => <div key={incident.id} className="rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{incident.title}</p><p className="mt-1 text-xs text-slate-500">{incident.checkKey} · {incident.severity} · {incident.occurrences} occurrences</p><p className="mt-1 text-xs text-slate-500">Last seen {new Date(incident.lastSeenAt).toLocaleString()}</p></div><StatusPill status={incident.status === "resolved" ? "Verified healthy" : incident.status === "acknowledged" ? "Degraded" : incident.severity === "critical" ? "Failed" : "Degraded"}/></div>
        {incident.status !== "resolved" && <div className="mt-3 flex flex-wrap gap-2">{incident.status === "open" && <button onClick={() => updateIncident(incident.id,"acknowledged")} disabled={incidentActionId===incident.id} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">Acknowledge</button>}<button onClick={() => updateIncident(incident.id,"resolved")} disabled={incidentActionId===incident.id} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Resolve incident</button></div>}
      </div>)}</div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No incident records are available. This is a verified empty queue only after the incident query succeeds.</p>}
    </section>

    <section className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-slate-900">Owner Notification Center</h2><p className="mt-1 text-xs text-slate-500">In-app notifications generated from deduplicated incidents. External email/SMS delivery is not configured here.</p></div><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">{notificationData.unreadCount || 0} unread</span></div>
      {notificationError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{notificationError}</p>}
      {notificationData.notifications?.length ? <div className="mt-4 space-y-2">{notificationData.notifications.map((notification) => <div key={notification.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{notification.title}</p><p className="mt-1 text-xs text-slate-500">{notification.message} · {notification.occurrences} occurrences</p><p className="mt-1 text-xs text-slate-400">{new Date(notification.lastSeenAt).toLocaleString()}</p></div><div className="flex items-center gap-2"><StatusPill status={notification.status==="resolved"?"Verified healthy":notification.status==="read"?"Degraded":"Failed"}/>{notification.status!=="resolved" && <button onClick={() => markNotification(notification.id,notification.status==="unread"?"read":"unread")} disabled={notificationActionId===notification.id} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">{notification.status==="unread"?"Mark read":"Mark unread"}</button>}</div></div>)}</div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No owner notifications are currently stored.</p>}
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-slate-900">Audit Logs</h2><p className="mt-1 text-xs text-slate-500">Latest owner and system actions, actor IDs, sources and outcomes. Sensitive event payloads are not shown.</p></div><span className="text-xs text-slate-500">{auditData.totalCount || 0} total events</span></div>
      {auditError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{auditError}</p>}
      {auditData.events?.length ? <div className="mt-4 max-h-80 overflow-auto rounded-xl border border-slate-200"><table className="w-full min-w-[600px] text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Source</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Actor ID</th></tr></thead><tbody>{auditData.events.map((event) => <tr key={event.id} className="border-t border-slate-100"><td className="px-3 py-2 text-slate-600">{new Date(event.createdAt).toLocaleString()}</td><td className="px-3 py-2 font-mono text-slate-800">{event.action}</td><td className="px-3 py-2 text-slate-600">{event.source}</td><td className="px-3 py-2 text-slate-600">{event.outcome}</td><td className="px-3 py-2 font-mono text-slate-500">{event.actorUserId || "system"}</td></tr>)}</tbody></table></div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No audit events have been recorded.</p>}
    </section>
\n    {overview?.evidenceConnected && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-base font-semibold text-slate-900">Scheduled scan evidence</h2><p className="mt-1 text-xs text-slate-500">Persisted GitHub Actions results. Only public HTTP availability is covered.</p></div>
        <StatusPill status={overview?.monitoringEnabled ? "Verified healthy" : overview?.lastRunAt ? "Stale" : "Not configured"}/>
      </div>
      {overview?.recentChecks?.length > 0 ? <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead><tr className="border-b text-xs text-slate-500"><th className="py-2">Route</th><th className="py-2">Result</th><th className="py-2">HTTP</th><th className="py-2 text-right">Latency</th></tr></thead>
          <tbody>{overview.recentChecks.map((item) => <tr key={item.path} className="border-b last:border-0"><td className="py-2.5 font-medium text-slate-700">{item.path}</td><td className="py-2.5"><StatusPill status={item.status === "passed" ? "Verified healthy" : "Failed"}/></td><td className="py-2.5 text-slate-600">{item.httpStatus ?? "—"}</td><td className="py-2.5 text-right tabular-nums text-slate-600">{item.durationMs} ms</td></tr>)}</tbody>
        </table>
      </div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Evidence storage is connected. Waiting for the first scheduled scan.</p>}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">Open incidents</h3><span className="text-xs tabular-nums text-slate-500">{overview?.openIncidents ?? 0} active</span></div>
        {overview?.incidents?.length > 0 ? <div className="mt-3 space-y-2">{overview.incidents.map((incident) => <article key={incident.id} className="rounded-xl border border-rose-100 bg-rose-50/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{incident.title}</p><span className="text-[11px] font-semibold uppercase text-rose-700">{incident.severity} · {incident.status}</span></div>
          <p className="mt-1 text-xs text-slate-600">Seen {new Date(incident.firstSeenAt).toLocaleString()} · {incident.occurrences} observations</p>
        </article>)}</div> : <p className="mt-3 text-sm text-slate-500">No open incidents recorded by the connected public HTTP scanner.</p>}
      </div>
    </section>}


    <section className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><Globe2 className="h-5 w-5 text-blue-700"/><h2 className="text-base font-semibold text-slate-900">Autonomous Global Tax Intelligence</h2></div>
          <p className="mt-1 text-xs leading-5 text-slate-500">Seven-country official-source watch. Content changes are review signals, not confirmed legal or tax-rate changes.</p>
        </div>
        <StatusPill status={overview?.agti?.status || "Untested"}/>
      </div>
      {agtiError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{agtiError}</p>}
      {reviewMessage && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{reviewMessage}</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Official sources</p><p className="mt-1 text-xl font-bold text-slate-900">{overview?.agti?.sourceCount ?? agtiQueue?.sources?.length ?? "—"}</p></div>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Observed in 36h</p><p className="mt-1 text-xl font-bold text-slate-900">{overview?.agti?.observedCount ?? "—"}</p></div>
        <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-700">Unavailable</p><p className="mt-1 text-xl font-bold text-amber-900">{overview?.agti?.unavailableCount ?? "—"}</p></div>
        <div className="rounded-xl bg-blue-50 p-3"><p className="text-xs text-blue-700">Pending review</p><p className="mt-1 text-xl font-bold text-blue-900">{overview?.agti?.pendingReviewCount ?? agtiQueue?.candidates?.length ?? "—"}</p></div>
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-600">{overview?.agti?.summary || "Official-source evidence is not yet available."} The monitor does not publish rates, interpret legislation as legal advice, or alter historical invoice tax snapshots.</p>
      <div className={"mt-4 rounded-xl border p-4 " + (agtiAllGood ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-semibold text-slate-900">Daily AGTI result</h3><p className="mt-1 text-xs text-slate-600">Official source freshness · last 36 hours</p></div>
          <span className={"rounded-full px-3 py-1 text-xs font-bold " + (agtiAllGood ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{agtiAllGood ? "All good — no source changes detected" : agtiQueue && agtiSources.length ? "Review required / checks incomplete" : "Waiting for source evidence"}</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-white p-3"><p className="text-[11px] text-slate-500">Sources monitored</p><p className="text-xl font-bold text-slate-900">{agtiSources.length}</p></div>
          <div className="rounded-lg bg-white p-3"><p className="text-[11px] text-slate-500">Fresh & reachable</p><p className="text-xl font-bold text-emerald-700">{agtiSources.filter((source) => source.lastCheckedAt && Date.now() - new Date(source.lastCheckedAt).getTime() <= 36 * 60 * 60 * 1000 && !source.lastErrorCode && source.lastHttpStatus >= 200 && source.lastHttpStatus < 400).length}</p></div>
          <div className="rounded-lg bg-white p-3"><p className="text-[11px] text-slate-500">Pending review</p><p className="text-xl font-bold text-blue-700">{agtiCandidates.length}</p></div>
          <div className="rounded-lg bg-white p-3"><p className="text-[11px] text-slate-500">Source errors / stale</p><p className="text-xl font-bold text-amber-700">{agtiSources.filter((source) => !source.lastCheckedAt || Date.now() - new Date(source.lastCheckedAt).getTime() > 36 * 60 * 60 * 1000 || source.lastErrorCode || !source.lastHttpStatus || source.lastHttpStatus < 200 || source.lastHttpStatus >= 400).length}</p></div>
        </div>
        <div className="mt-4"><h3 className="text-xs font-semibold text-slate-800">Country-wise source coverage</h3><div className="mt-3 space-y-3">{agtiCountryStats.map((item) => <div key={item.country}><div className="mb-1 flex items-center justify-between text-xs"><span className="font-semibold text-slate-700">{item.country}</span><span className="text-slate-500">{item.healthy}/{item.total} fresh · {item.pending} pending</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-500" style={{ width: item.total ? (item.healthy / item.total * 100) + "%" : "0%" }}/></div></div>)}</div></div>
        <p className="mt-3 text-[11px] leading-5 text-slate-500">“All good” means monitored official pages were reachable and no page-change candidate is waiting. It does not certify that every tax rule is legally current or published.</p>
      </div>
      <div className="mt-5">
        <h3 className="text-sm font-semibold text-slate-900">Official source coverage</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead><tr className="border-b text-slate-500"><th className="py-2 pr-3">Country</th><th className="py-2 pr-3">Authority</th><th className="py-2 pr-3">Last check</th><th className="py-2 pr-3">HTTP</th><th className="py-2">Status</th></tr></thead>
            <tbody>{(agtiQueue?.sources || []).map((source) => {
              const unavailable = Boolean(source.lastErrorCode) || !source.lastHttpStatus || source.lastHttpStatus < 200 || source.lastHttpStatus >= 400;
              return <tr key={source.sourceKey} className="border-b last:border-0">
                <td className="py-2.5 pr-3 font-semibold text-slate-700">{source.countryCode}</td>
                <td className="py-2.5 pr-3"><a className="font-medium text-blue-700 underline-offset-2 hover:underline" href={source.sourceUrl} target="_blank" rel="noreferrer">{source.authority}</a><p className="mt-0.5 text-[11px] text-slate-500">{source.category}</p></td>
                <td className="py-2.5 pr-3 text-slate-600">{source.lastCheckedAt ? new Date(source.lastCheckedAt).toLocaleString() : "Never checked"}</td>
                <td className="py-2.5 pr-3 text-slate-600">{source.lastHttpStatus ?? "—"}</td>
                <td className="py-2.5"><StatusPill status={unavailable ? "Unavailable" : "Verified healthy"}/>{source.lastErrorCode && <p className="mt-1 text-[10px] text-rose-600">{source.lastErrorCode}</p>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </div>
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">Page-change candidates requiring owner review</h3><span className="text-xs text-slate-500">{agtiQueue?.candidates?.length ?? 0} pending</span></div>
        {(agtiQueue?.candidates || []).length === 0
          ? <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No pending source-change candidates are currently queued.</p>
          : <div className="mt-3 space-y-3">{agtiQueue.candidates.map((candidate) => <article key={candidate.id} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold text-slate-900">{candidate.authority} · {candidate.countryCode}</p><p className="mt-1 text-xs text-slate-600">{candidate.sourceKey} · Detected {new Date(candidate.detectedAt).toLocaleString()}</p></div><StatusPill status="Degraded"/></div>
            <p className="mt-2 text-xs leading-5 text-slate-600">The source page content hash changed. This is not proof that a tax law, rate, jurisdiction or effective date changed.</p>
            {candidate.preliminaryAnalysis && <div className="mt-3 rounded-lg border border-amber-100 bg-white/80 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Preliminary source analysis · lexical only</p><p className="mt-1 text-xs font-semibold text-slate-800">{candidate.preliminaryAnalysis.candidateType?.replaceAll("_", " ") || "Content change"}</p><p className="mt-1 text-[11px] text-slate-600">Possible rates: {(candidate.preliminaryAnalysis.possibleRates || []).join(", ") || "None detected"} · Possible dates: {(candidate.preliminaryAnalysis.possibleDates || []).join(", ") || "None detected"}</p>{candidate.preliminaryAnalysis.noticeReferences?.length > 0 && <p className="mt-1 text-[11px] text-slate-600">Notice references: {candidate.preliminaryAnalysis.noticeReferences.join(", ")}</p>}</div>}
            {candidate.sourceExcerpt && <details className="mt-2 rounded-lg bg-white/80 p-3"><summary className="cursor-pointer text-xs font-medium text-blue-700">View captured official-source excerpt</summary><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">{candidate.sourceExcerpt}</p></details>}
            <a className="mt-1 inline-block text-xs font-medium text-blue-700 underline-offset-2 hover:underline" href={candidate.sourceUrl} target="_blank" rel="noreferrer">Open official source</a>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={reviewingCandidate === candidate.id} onClick={() => reviewAgtiCandidate(candidate.id, "approved_for_analysis")} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{reviewingCandidate === candidate.id ? "Saving…" : "Acknowledge for legal analysis"}</button>
              <button type="button" disabled={reviewingCandidate === candidate.id} onClick={() => reviewAgtiCandidate(candidate.id, "rejected")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">Dismiss candidate</button>
            </div>
          </article>)}</div>}
      </div>
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-slate-900">Command Center implementation coverage</h2><p className="mt-1 text-xs text-slate-500">These counts use effective module statuses. A module remains Untested until its own evidence collector is connected.</p></div><span className="text-xs font-semibold text-slate-500">{departments.length} departments tracked</span></div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          ["Verified healthy", departments.filter(([name]) => (overview?.moduleStatuses?.[name] || "Untested") === "Verified healthy").length],
          ["Degraded", departments.filter(([name]) => overview?.moduleStatuses?.[name] === "Degraded").length],
          ["Failed", departments.filter(([name]) => overview?.moduleStatuses?.[name] === "Failed").length],
          ["Stale", departments.filter(([name]) => overview?.moduleStatuses?.[name] === "Stale").length],
          ["Unavailable", departments.filter(([name]) => overview?.moduleStatuses?.[name] === "Unavailable").length],
          ["Untested", departments.filter(([name]) => !overview?.moduleStatuses?.[name] || overview.moduleStatuses[name] === "Untested").length],
          ["Not configured", departments.filter(([name]) => overview?.moduleStatuses?.[name] === "Not configured").length]
        ].map(([label, count]) => <div key={label} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{count}</p></div>)}
      </div>
    </section>

    {overview?.rootCauseOverview && <section className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">AI Root Cause Detective · free evidence triage</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">Rule-assisted analysis of department evidence. It uses no paid model API and never reads customer records, prompts or raw logs.</p>
        </div>
        <StatusPill status={overview.rootCauseOverview.status || "Untested"}/>
      </div>
      <p className="mt-3 text-sm leading-6 text-slate-700">{overview.rootCauseOverview.summary}</p>
      {overview.rootCauseOverview.findings?.length > 0
        ? <div className="mt-4 space-y-3">{overview.rootCauseOverview.findings.map((finding) => <article key={finding.module} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{finding.module}</h3><StatusPill status={finding.status}/></div>
          <p className="mt-2 text-xs leading-5 text-slate-600"><strong>Evidence:</strong> {finding.evidence}</p>
          <p className="mt-2 text-xs leading-5 text-slate-700"><strong>Likely cause:</strong> {finding.likelyCause}</p>
          <p className="mt-2 text-xs leading-5 text-slate-700"><strong>Next step:</strong> {finding.recommendedNextStep}</p>
          <p className="mt-1 text-[11px] text-slate-500">Confidence: limited · Verify before taking action</p>
        </article>)}</div>
        : <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">No current actionable failures were found in the available department summaries.</p>}
      {overview.rootCauseOverview.coverageGaps?.length > 0 && <div className="mt-4 border-t border-slate-100 pt-3">
        <h3 className="text-sm font-semibold text-slate-900">Coverage gaps · not errors</h3>
        <p className="mt-1 text-xs leading-5 text-slate-500">{overview.rootCauseOverview.coverageGapCount} departments still need their own operational evidence or configuration.</p>
        <div className="mt-2 flex flex-wrap gap-2">{overview.rootCauseOverview.coverageGaps.map((gap) => <span key={gap.module} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{gap.module} · {gap.status}</span>)}</div>
      </div>}
      <p className="mt-3 text-[11px] leading-5 text-slate-500">{overview.rootCauseOverview.scope}</p>
    </section>}

    <section className="overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-blue-100 bg-blue-50/70 px-5 py-4">
        <span className="rounded-xl bg-blue-700 p-2 text-white"><Bot className="h-5 w-5"/></span>
        <div className="min-w-0 flex-1"><h2 className="text-base font-semibold text-slate-900">Private Controls AI</h2><p className="text-xs text-slate-600">Separate owner-only operations AI · not Workspace Nova</p></div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">Owner only</span>
      </div>
      <div className="space-y-3 p-4">
        <p className="text-xs leading-5 text-slate-600">Inspect department health, explain failures, review AGTI source evidence, check Nova monitoring and identify the next safe repair. It receives redacted Controls summaries only; messages are not saved as Workspace Nova memory. It cannot publish tax rules or change production.</p>
        <div className="max-h-[360px] space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-3">
          {controlsAiMessages.length === 0 && <div className="rounded-lg border border-dashed border-blue-200 bg-white p-3 text-sm text-slate-600">Try: “Poore Controls ka audit karo. Sabse serious 5 problems evidence ke saath batao aur unke fixes ka order do.”</div>}
          {controlsAiMessages.map((item, index) => <article key={index} className={`max-w-[95%] whitespace-pre-wrap rounded-xl p-3 text-sm leading-6 ${item.role === "owner" ? "ml-auto bg-blue-700 text-white" : "mr-auto border border-slate-200 bg-white text-slate-800"}`}>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">{item.role === "owner" ? "You" : "Controls AI"}</p>{item.text}
            {item.checkedAt && <p className="mt-2 text-[10px] opacity-60">Evidence checked: {new Date(item.checkedAt).toLocaleString()}</p>}
          </article>)}
          {controlsAiSending && <p className="text-xs text-slate-500" role="status">Controls AI is reviewing current evidence…</p>}
        </div>
        {controlsAiError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{controlsAiError}</p>}
        <form onSubmit={sendControlsAiMessage} className="flex items-end gap-2">
          <textarea value={controlsAiInput} onChange={(event) => setControlsAiInput(event.target.value)} maxLength={1800} rows={2} placeholder="Ask Controls AI about a department, issue or AGTI…" className="min-h-[48px] flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"/>
          <button type="submit" disabled={controlsAiSending || !controlsAiInput.trim()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white disabled:opacity-50"><Send className="h-4 w-4"/>{controlsAiSending ? "Reviewing…" : "Send"}</button>
        </form>
        <p className="text-[11px] text-slate-500">Read-only diagnostic assistant. All code, tax-rule, configuration and deployment changes require separate review and owner approval.</p>
      </div>
    </section>

    {error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</div>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {departments.map(([name, Icon]) => <button type="button" key={name} onClick={() => setSelectedDepartment(name)} className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-300">
        <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="rounded-xl bg-blue-50 p-2.5 text-blue-700"><Icon className="h-5 w-5"/></span><h2 className="text-sm font-semibold text-slate-900">{name}</h2></div><StatusPill status={overview?.moduleStatuses?.[name] || "Untested"}/></div>
        <p className="mt-3 text-xs leading-5 text-slate-500">{overview?.moduleSummaries?.[name] || (name === "AI Repair Engineer (guided)" ? "Human-led repair suggestions only. AI cannot change source code, infrastructure or deployments." : name === "Autonomous Global Tax Intelligence (AGTI)" ? "Daily official-source page change detection across seven supported countries. Changes create review candidates only; no tax rate or invoice snapshot is auto-published." : "No verified monitoring evidence is connected for this module yet.")}</p>
      </button>)}
    </section>

        {selectedDepartment && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-2 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={selectedDepartment + " details"} onClick={() => setSelectedDepartment("")}>
      <section className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3"><div><p className="text-[11px] font-bold uppercase tracking-wide text-blue-700">Department detail</p><h2 className="mt-1 text-xl font-bold text-slate-900">{selectedDepartment}</h2></div><button type="button" onClick={() => setSelectedDepartment("")} className="rounded-lg border px-3 py-2 text-xs font-semibold text-slate-700">Close</button></div>
        <div className="mt-4 flex flex-wrap items-center gap-3"><StatusPill status={overview?.moduleStatuses?.[selectedDepartment] || "Untested"}/><span className="text-xs text-slate-500">Latest recorded status</span></div>
        <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">{overview?.moduleSummaries?.[selectedDepartment] || "No department-specific evidence collector is connected yet. This department remains Untested until real checks are implemented and recorded."}</p>
        <div className="mt-4 rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold text-slate-900">Available test evidence</h3>
          {selectedDepartment.includes("API") ? <p className="mt-2 text-xs text-slate-600">{apiDiagnostics?.checks?.length || 0} API checks recorded.</p> : selectedDepartment.includes("Database") ? <p className="mt-2 text-xs text-slate-600">{databaseDiagnostics?.checks?.length || 0} database checks recorded.</p> : selectedDepartment.includes("Security") ? <p className="mt-2 text-xs text-slate-600">{securityDiagnostics?.checks?.length || 0} security checks recorded.</p> : selectedDepartment.includes("Website") || selectedDepartment.includes("Workflow") ? <p className="mt-2 text-xs text-slate-600">{browserDiagnostics?.checks?.length || 0} browser checks recorded.</p> : selectedDepartment.includes("Country") ? <p className="mt-2 text-xs text-slate-600">{countryOperations?.checks?.length || 0} country regression checks recorded.</p> : selectedDepartment.includes("AGTI") ? <p className="mt-2 text-xs text-slate-600">{agtiSources.length} official sources · {agtiCandidates.length} pending source candidates. Full source and candidate report is available in the AGTI section below.</p> : <p className="mt-2 text-xs text-slate-600">Department-specific detailed checks are not yet available. No test status is inferred.</p>}
        </div>
      </section>
    </div>}
<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2"><CircleHelp className="h-5 w-5 text-blue-700"/><h2 className="font-semibold text-slate-900">AI diagnostic policy</h2></div>
      <p className="mt-2 text-sm leading-6 text-slate-600">AI is read-only: it may analyze redacted logs, failed checks, traces and deployment evidence, then report the exact affected feature, evidence, probable root cause, confidence and suggested repair. All changes are made by a human after review. AI cannot edit source code, create commits or pull requests, change infrastructure, or deploy fixes.</p>
    </section>
    <p className="text-xs text-slate-500">Health states remain Untested until an automated check has actually run and its evidence has been stored. No estimated scores or synthetic results are displayed.</p>
  </main>;
}
