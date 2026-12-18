import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";

const field = "block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm";

export default function ProjectExecutionPanel({ projects = [], workspaceId, canManage, onChanged }) {
  const [projectId, setProjectId] = useState("");
  const [tasks, setTasks] = useState([]);
  const [data, setData] = useState({ milestones: [], dependencies: [], workload: [] });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const retries = useRef(new Map());

  useEffect(() => {
    if (!projectId && projects.length) setProjectId(projects[0].id);
    if (projectId && !projects.some(project => project.id === projectId)) setProjectId(projects[0]?.id || "");
  }, [projects, projectId]);

  const refresh = useCallback(async () => {
    if (!workspaceId || !projectId) return;
    setLoading(true);
    setError("");
    try {
      const [execution, taskResult] = await Promise.all([
        supabase.rpc("main_workspace_project_execution", {
          p_workspace_id: workspaceId, p_action: "list", p_values: { project_id: projectId }, p_key: crypto.randomUUID(),
        }),
        supabase.from("workspace_tasks").select("id,title,status,assignee,due_date")
          .eq("workspace_id", workspaceId).eq("project_id", projectId).is("deleted_at", null)
          .order("title").limit(201),
      ]);
      if (execution.error || !execution.data?.ok) throw new Error(execution.data?.reason || execution.error?.message || "Could not load project execution.");
      if (taskResult.error) throw new Error(taskResult.error.message || "Could not load project tasks.");
      setData(execution.data.data || { milestones: [], dependencies: [], workload: [] });
      setTasks(taskResult.data || []);
    } catch (problem) {
      setError(problem.message || "Could not load project execution.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId, projectId]);

  useEffect(() => { refresh(); }, [refresh]);

  const command = async (action, values) => {
    if (!workspaceId) return false;
    setBusy(true);
    setError("");
    setNotice("");
    const retryKey = JSON.stringify([workspaceId, action, values]);
    if (!retries.current.has(retryKey)) retries.current.set(retryKey, crypto.randomUUID());
    try {
      const { data: result, error: problem } = await supabase.rpc("main_workspace_project_execution", {
        p_workspace_id: workspaceId, p_action: action, p_values: values, p_key: retries.current.get(retryKey),
      });
      if (problem || !result?.ok) throw new Error(result?.reason || problem?.message || "Could not save this project change.");
      retries.current.delete(retryKey);
      setNotice("Project updated.");
      if (action !== "archive_project") await refresh();
      onChanged?.();
      return true;
    } catch (problem) {
      setError(problem.message || "Could not save this project change.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!projects.length) return null;
  const milestoneSubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (await command("create_milestone", { ...values, project_id: projectId })) form.reset();
  };
  const renameSubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await command("rename_project", { project_id: projectId, name: new FormData(form).get("name") })) form.reset();
  };
  const dependencySubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (values.task_id === values.depends_on_task_id) {
      setError("Choose two different tasks.");
      return;
    }
    if (await command("add_dependency", values)) form.reset();
  };

  return <section className="task-surface task-project-execution space-y-3 rounded-xl border p-3">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div><h2 className="font-semibold">Project execution</h2><p className="text-xs text-slate-600">Milestones, dependencies and team workload</p></div>
      <label className="min-w-48 flex-1">Project
        <select className={field} value={projectId} onChange={event => setProjectId(event.target.value)}>
          {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>
      <button type="button" className="rounded-lg border px-3 py-2 text-sm" disabled={loading || busy} onClick={refresh}>Refresh</button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {loading ? <p role="status" className="text-sm">Loading project execution…</p> : <>
      <div className="rounded-lg border p-3">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <strong>Project progress</strong>
          <span>{data.summary?.completed || 0} / {data.summary?.total || 0} tasks complete · {data.summary?.overdue || 0} overdue</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200" role="progressbar"
          aria-label="Project completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={data.summary?.progress_percent || 0}>
          <div className="h-full rounded-full bg-teal-600" style={{ width: (data.summary?.progress_percent || 0) + "%" }} />
        </div>
      </div>
      {canManage && <div className="flex flex-wrap items-end gap-2">
        <form onSubmit={renameSubmit} className="flex flex-1 flex-wrap items-end gap-2">
          <label className="min-w-48 flex-1 text-sm">Rename project
            <input name="name" key={projectId + (projects.find(project => project.id === projectId)?.name || "")}
              defaultValue={projects.find(project => project.id === projectId)?.name || ""} className={field} maxLength={120} required />
          </label>
          <button disabled={busy} className="rounded-lg border px-3 py-2 text-sm">Save name</button>
        </form>
        {!confirmArchive ? <button type="button" disabled={busy} className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700"
          onClick={() => setConfirmArchive(true)}>Archive project</button> :
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm project archive">
            <span className="text-xs text-slate-600">Active tasks must all be Done.</span>
            <button type="button" disabled={busy} className="rounded-lg bg-red-700 px-3 py-2 text-sm text-white"
              onClick={() => { setConfirmArchive(false); command("archive_project", { project_id: projectId }); }}>Confirm archive</button>
            <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 text-sm"
              onClick={() => setConfirmArchive(false)}>Cancel</button>
          </div>}
      </div>}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <h3 className="font-semibold">Milestones</h3>
          {data.milestones.length ? data.milestones.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2">
            <span className="text-sm">{item.title}{item.due_date ? " · " + item.due_date : ""}</span>
            {canManage ? <select aria-label={"Status for milestone " + item.title} className={field + " max-w-32"}
              value={item.status} disabled={busy} onChange={event => command("set_milestone_status", { milestone_id: item.id, status: event.target.value })}>
              <option value="todo">To do</option><option value="doing">Doing</option><option value="done">Done</option>
            </select> : <span className="text-xs text-slate-600">{item.status}</span>}
          </div>) : <p className="text-sm text-slate-500">No milestones yet.</p>}
          {canManage && <form onSubmit={milestoneSubmit} className="grid gap-2 rounded-lg border p-2">
            <label className="text-sm">Milestone title<input name="title" className={field} maxLength={160} required /></label>
            <label className="text-sm">Target date<input name="due_date" type="date" className={field} /></label>
            <button disabled={busy} className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white">Add milestone</button>
          </form>}
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold">Task dependencies</h3>
          {data.dependencies.length ? data.dependencies.map(item => <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
            <span>{item.task_title} depends on {item.depends_on_title}</span>
            {canManage && <button type="button" disabled={busy} className="text-red-700 underline"
              onClick={() => command("remove_dependency", { task_id: item.task_id, depends_on_task_id: item.depends_on_task_id })}>Remove</button>}
          </div>) : <p className="text-sm text-slate-500">No dependencies defined.</p>}
          {canManage && <form onSubmit={dependencySubmit} className="grid gap-2 rounded-lg border p-2">
            <label className="text-sm">Task<select name="task_id" className={field} required defaultValue="">
              <option value="">Choose task</option>{tasks.slice(0, 200).map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
            </select></label>
            <label className="text-sm">Depends on<select name="depends_on_task_id" className={field} required defaultValue="">
              <option value="">Choose prerequisite</option>{tasks.slice(0, 200).map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
            </select></label>
            <button disabled={busy || tasks.length < 2} className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white">Add dependency</button>
          </form>}
          {tasks.length > 200 && <p className="text-xs text-slate-500">Showing the first 200 project tasks for dependency selection.</p>}
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Workload overview</h3>
        {data.workload.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.workload.map(person => <div key={person.user_id} className="rounded-lg border p-2">
            <p className="font-medium text-sm">{person.name || "Workspace member"}</p>
            <p className="text-xs text-slate-600">{person.open_tasks} open · {person.doing_tasks} in progress · {person.overdue_tasks} overdue</p>
          </div>)}
        </div> : <p className="text-sm text-slate-500">No assigned workload in this project.</p>}
      </div>
    </>}
  </section>;
}
