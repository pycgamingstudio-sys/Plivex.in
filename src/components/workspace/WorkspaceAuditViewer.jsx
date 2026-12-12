import { useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";

export default function WorkspaceAuditViewer({ workspaceId }) {
  const [records, setRecords] = useState([]);
  const [before, setBefore] = useState(null);
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setBusy(true);
      setError("");
      try {
        const { data, error: problem } = await supabase.rpc("main_workspace_read_audit", {
          p_workspace_id: workspaceId,
          p_before_at: before?.occurred_at ?? null,
          p_before_id: before?.id ?? null,
        }).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (problem) throw problem;
        setRecords(previous => before ? [...previous, ...data] : data);
        setMore(data.length === 50);
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem.code === "42501" ? "Your role cannot view the workspace audit log." : "Could not load audit events.");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    if (workspaceId) void load();
    return () => controller.abort();
  }, [workspaceId, before, retry]);

  return <section className="space-y-3 rounded-2xl border bg-white p-4">
    <h2 className="text-lg font-semibold">Workspace audit log</h2>
    {error && <p role="alert">{error} <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
    {busy && <p role="status">Loading audit events…</p>}
    {!busy && !error && !records.length && <p>No audit events yet.</p>}
    {records.map(event => <details className="rounded-xl border bg-white p-3" key={event.id}>
      <summary>
        <span className="font-semibold">{event.action.replaceAll("_", " ").replaceAll(".", " · ")}</span>
        <time className="ml-2 text-xs text-slate-600" dateTime={event.occurred_at}>{new Date(event.occurred_at).toLocaleString()}</time>
      </summary>
      <p className="break-all text-sm">{event.entity_type}{event.entity_id && " · " + event.entity_id}</p>
      <p className="break-all text-xs">{event.actor_id ? "User " + event.actor_id : "System"}</p>
      <pre className="overflow-x-auto rounded-lg bg-slate-50 p-2 text-xs">{JSON.stringify(event.metadata, null, 2)}</pre>
    </details>)}
    {more && !busy && !error && <button type="button" className="min-h-11 rounded-xl border px-3 text-[#123BB0]" onClick={() => setBefore(records.at(-1))}>Load older events</button>}
  </section>;
}
