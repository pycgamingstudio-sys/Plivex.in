import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import {
  Activity, AlertTriangle, Bell, BrainCircuit, CircleHelp,
  Database, FileCheck2, FileText, Globe2, Gauge, GitBranch,
  LayoutDashboard, LockKeyhole, Network, Search, Settings2, ShieldCheck,
  Users, Wallet, Workflow, RefreshCw, Wrench
} from "lucide-react";

const departments = [
  ["Executive Overview", LayoutDashboard],
  ["Live System Health", Activity],
  ["Deep Website Scanner", Search],
  ["Button & Workflow Verification", Workflow],
  ["Invoice & Financial Verification", FileCheck2],
  ["AI Root Cause Detective", BrainCircuit],
  ["AI Repair Guidance", Wrench],
  ["Security Operations Center", ShieldCheck],
  ["Database Inspector", Database],
  ["API Diagnostics", Network],
  ["Customer Management", Users],
  ["Revenue & Subscription Intelligence", Wallet],
  ["Global Country Operations", Globe2],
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
    "Not configured": "bg-violet-50 text-violet-700"
  };
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${styles[status] || styles.Untested}`}>{status}</span>;
}

export default function Controls() {
  const [access, setAccess] = useState("checking");
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("owner-controls", { body: { action: "overview" } });
      if (invokeError) throw new Error(invokeError.message || "Owner authorization could not be verified.");
      if (!data?.authorized) {
        setAccess("denied");
        setOverview(null);
        return;
      }
      setAccess("allowed");
      setOverview(data.overview || null);
    } catch (e) {
      setAccess("unavailable");
      setOverview(null);
      setError(e?.message || "Controls service is unavailable.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (access === "checking") return <div className="mx-auto max-w-3xl p-8 text-center text-sm text-slate-500" role="status">Verifying private Platform Owner access…</div>;
  if (access !== "allowed") return <main className="mx-auto max-w-xl rounded-2xl border bg-white p-8 text-center shadow-sm">
    <LockKeyhole className="mx-auto h-9 w-9 text-slate-500" />
    <h1 className="mt-4 text-xl font-bold text-slate-900">Controls access unavailable</h1>
    <p className="mt-2 text-sm text-slate-600">{error || "This account is not authorized for Platform Owner controls."}</p>
    <p className="mt-3 text-xs text-slate-500">Access requires the server-verified Platform Owner identity and an MFA-authenticated session (AAL2).</p>
    <button onClick={load} disabled={refreshing} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"><RefreshCw className="h-4 w-4"/>Retry verification</button>
  </main>;

  const lastRun = overview?.lastRunAt ? new Date(overview.lastRunAt).toLocaleString() : "No scan evidence received";
  return <main className="space-y-6">
    <header className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-violet-900 px-5 py-7 text-white md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.18em] text-violet-200">PLIVEX / PRIVATE COMPANY OPERATIONS</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Controls</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-200">One private place to inspect platform quality, security, operations and business health.</p>
          </div>
          <button onClick={load} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}/>Refresh</button>
        </div>
      </div>
      <div className="grid gap-4 px-5 py-5 sm:grid-cols-3 md:px-8">
        <div><p className="text-xs text-slate-500">Monitoring state</p><p className="mt-1 text-lg font-bold text-slate-900">{overview?.monitoringEnabled ? "Enabled" : "Not yet connected"}</p></div>
        <div><p className="text-xs text-slate-500">Latest evidence</p><p className="mt-1 text-sm font-semibold text-slate-900">{lastRun}</p></div>
        <div><p className="text-xs text-slate-500">Open incidents</p><p className="mt-1 text-lg font-bold text-slate-900">{Number.isInteger(overview?.openIncidents) ? overview.openIncidents : "Not available"}</p></div>
      </div>
    </header>

    <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm leading-6 text-sky-950">
      <strong>Monitoring boundary:</strong> the scheduled GitHub check currently tests public HTTP availability only. Its reports are stored as workflow artifacts and are not yet connected to this dashboard. All other modules remain Untested until their own evidence collectors are implemented.
    </section>

    {error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</div>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {departments.map(([name, Icon]) => <article key={name} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="rounded-xl bg-violet-50 p-2.5 text-violet-700"><Icon className="h-5 w-5"/></span><h2 className="text-sm font-semibold text-slate-900">{name}</h2></div><StatusPill status={overview?.moduleStatuses?.[name] || "Untested"}/></div>
        <p className="mt-3 text-xs leading-5 text-slate-500">{overview?.moduleSummaries?.[name] || (name === "AI Repair Guidance" ? "Human-led repair suggestions only. AI cannot change source code, infrastructure or deployments." : "No verified monitoring evidence is connected for this module yet.")}</p>
      </article>)}
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2"><CircleHelp className="h-5 w-5 text-violet-700"/><h2 className="font-semibold text-slate-900">AI diagnostic policy</h2></div>
      <p className="mt-2 text-sm leading-6 text-slate-600">AI is read-only: it may analyze redacted logs, failed checks, traces and deployment evidence, then report the exact affected feature, evidence, probable root cause, confidence and suggested repair. All changes are made by a human after review. AI cannot edit source code, create commits or pull requests, change infrastructure, or deploy fixes.</p>
    </section>
    <p className="text-xs text-slate-500">Health states remain Untested until an automated check has actually run and its evidence has been stored. No estimated scores or synthetic results are displayed.</p>
  </main>;
}
