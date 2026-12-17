import { ErrorState } from "@/components/ui/workspace";
import "./workspace-tasks.css";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { overdueTasks, taskStatuses, todayForWorkspace } from "./taskModel.mjs";
import ProjectExecutionPanel from "./ProjectExecutionPanel.jsx";

const field = "block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm";
const taskColumns = "id,title,description,status,priority,due_date,assignee,project_id,linked_entity_type,linked_entity_id";
const recordTypes = new Set(["invoice", "customer", "lead", "ticket"]);

export function RecordTasks({ type, id }) {
  const [open, setOpen] = useState(false);
  if (!id) return null;
  return <div className="basis-full rounded-lg border p-2">
    <button type="button" aria-expanded={open} className="text-sm font-semibold text-violet-700"
      onClick={() => setOpen(value => !value)}>Tasks</button>
    {open && <div className="mt-3" aria-label="Tasks for this record">
      <WorkspaceTasks key={type + id} linkedType={type} linkedRecordId={id} />
    </div>}
  </div>;
}

export function MyTasksCard({ home = false, onRetry } = {}) {
  const { user } = useAuth();
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    if (!user?.workspace_id) return;
    const today = todayForWorkspace(user.country_code);
    supabase.from("workspace_tasks").select("id", { head: true, count: "exact" })
      .eq("workspace_id", user.workspace_id).eq("assignee", user.id).neq("status", "done").lt("due_date", today)
      .then(({ error, count }) => { if (active) setResult({ error, count }); });
    return () => { active = false; };
  }, [user?.workspace_id, user?.id, user?.country_code]);

  if (result?.error && home) return null;
  if (result?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className="rounded-2xl border bg-white p-4">
    <h2 className="font-semibold">My tasks</h2>
    <p aria-live="polite" className="my-2 text-sm text-slate-600">
      {!result ? "Checking tasks…" : result.error ? "Could not check overdue tasks." : `${result.count || 0} overdue`}
    </p>
    <Link className="text-sm font-semibold text-[#123BB0] underline" to="/workspace/tasks?mine=1">View my tasks</Link>
  </section>;
}

export default function WorkspaceTasks({ linkedType, linkedRecordId } = {}) {
  const { user } = useAuth();
  const [query] = useSearchParams();
  const workspaceId = user?.workspace_id;
  const type = linkedType || query.get("type");
  const recordId = linkedRecordId || query.get("record");
  const linked = recordTypes.has(type) && /^[0-9a-f-]{36}$/i.test(recordId || "");
  const [view, setView] = useState("board");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(query.get("mine") ? "mine" : "all");
  const [tasks, setTasks] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const targetTask = linkedRecordId ? null : query.get("task");
  const [selected, setSelected] = useState("");
  const [comments, setComments] = useState([]);
  const [watching, setWatching] = useState(false);
  const [followUps, setFollowUps] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detailsError, setDetailsError] = useState("");
  const [version, setVersion] = useState(0);
  const retries = useRef(new Map());
  const canAssign = ["admin", "manager"].includes(user?.role);

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    let tasksQuery = supabase.from("workspace_tasks").select(taskColumns).eq("workspace_id", workspaceId);
    if (targetTask && /^[0-9a-f-]{36}$/i.test(targetTask)) tasksQuery = tasksQuery.eq("id", targetTask);
    if (linked) tasksQuery = tasksQuery.eq("linked_entity_type", type).eq("linked_entity_id", recordId);
    if (filter === "mine" || filter === "overdue") tasksQuery = tasksQuery.eq("assignee", user.id);
    if (filter === "overdue") tasksQuery = tasksQuery.neq("status", "done").lt("due_date", todayForWorkspace(user.country_code));
    if (search.trim()) tasksQuery = tasksQuery.ilike("title", "%" + search.trim().replace(/[\\%_]/g, "\\$&") + "%");
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      Promise.all([
        tasksQuery.order("due_date", { nullsFirst: false }).order("id").range(page * 200, page * 200 + 199),
        supabase.from("workspace_projects").select("id,name").eq("workspace_id", workspaceId).order("name"),
        canAssign ? supabase.from("workspace_members").select("user_id,name").eq("workspace_id", workspaceId).eq("status", "active").order("name") : Promise.resolve({ data: [] }),
      ]).then(([taskResult, projectResult, memberResult]) => {
        if (!active) return;
        if (taskResult.error || projectResult.error) {
          if (page === 0) setTasks([]);
          setHasMore(false);
          setProjects([]);
          setError("Could not load tasks. Try refreshing.");
        } else {
          setTasks(current => page === 0 ? (taskResult.data || []) : [...current, ...(taskResult.data || [])]);
          setHasMore((taskResult.data || []).length === 200);
          setProjects(projectResult.data || []);
        }
        setMembers(memberResult.data || []);
        setLoading(false);
      });
    }, search ? 200 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [workspaceId, linked, type, recordId, filter, search, version, user?.id, user?.country_code, canAssign, targetTask, page]);

  useEffect(() => { setPage(0); }, [workspaceId, linked, type, recordId, filter, search, targetTask]);

  useEffect(() => {
    if (targetTask && /^[0-9a-f-]{36}$/i.test(targetTask)) setSelected(targetTask);
  }, [targetTask]);

  useEffect(() => {
    if (!workspaceId || !selected) return;
    let active = true;
    setDetailsError("");
    Promise.all([
      supabase.from("workspace_task_comments").select("id,body,created_at").eq("workspace_id", workspaceId).eq("task_id", selected).order("created_at"),
      supabase.from("workspace_task_watchers").select("task_id").eq("workspace_id", workspaceId).eq("task_id", selected).maybeSingle(),
    ]).then(([commentResult, watcherResult]) => {
      if (!active) return;
      if (commentResult.error || watcherResult.error) setDetailsError("Could not load task details.");
      setComments(commentResult.data || []);
      setWatching(Boolean(watcherResult.data));
    });
    return () => { active = false; };
  }, [workspaceId, selected, version]);

  useEffect(() => {
    if (!workspaceId || !canAssign || linked) return;
    let active = true;
    supabase.from("workspace_settings").select("task_invoice_followups").eq("workspace_id", workspaceId).maybeSingle()
      .then(({ data }) => { if (active && data) setFollowUps(Boolean(data.task_invoice_followups)); });
    return () => { active = false; };
  }, [workspaceId, canAssign, linked, version]);

  const command = async (action, values) => {
    setBusy(true);
    setError("");
    setNotice("");
    if (!navigator.onLine) {
      setError("You’re offline. Reconnect and try again. Keep this tab open to keep any text you wrote.");
      setBusy(false);
      return false;
    }
    const key = JSON.stringify([workspaceId, action, values]);
    if (!retries.current.has(key)) retries.current.set(key, crypto.randomUUID());
    try {
      const { data, error: problem } = await supabase.rpc("main_workspace_task_command", {
        p_workspace_id: workspaceId, p_action: action, p_values: values, p_key: retries.current.get(key),
      });
      if (problem || !data?.ok) throw new Error(data?.reason || "Could not save. Try again.");
      retries.current.delete(key);
      setNotice({
        create_task: "Task created.", create_project: "Project created.", set_status: "Status updated.",
        comment: "Comment added.", watch: "Watching task.", unwatch: "Task unwatched.", set_invoice_followups: "Follow-up preference saved.",
      }[action] || "Saved.");
      setPage(0);
      setVersion(current => current + 1);
      return true;
    } catch (problem) {
      setError(problem.message);
      return false;
    } finally { setBusy(false); }
  };

  const create = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (linked) Object.assign(values, { linked_entity_type: type, linked_entity_id: recordId });
    if (await command("create_task", values)) form.reset();
  };
  const taskCard = task => <article key={task.id} className="task-record space-y-2 rounded-xl border bg-white p-3">
    <button type="button" className="text-left font-semibold text-violet-700" onClick={() => {
      setComments([]); setWatching(false); setSelected(task.id);
    }}>{task.title}</button>
    {task.description && <p className="whitespace-pre-wrap text-sm">{task.description}</p>}
    {overdueTasks([task], todayForWorkspace(user?.country_code)).length > 0 && <p className="task-overdue text-xs font-semibold text-red-700">Overdue</p>}
    <p className="text-xs text-slate-600">{task.priority} priority{task.due_date && " · Due " + task.due_date}</p>
    {!linkedRecordId && <p className="text-xs text-slate-600">
      {task.assignee === user?.id ? "Assigned to me" : members.find(member => member.user_id === task.assignee)?.name || "Assigned"}
      {task.project_id && projects.find(project => project.id === task.project_id) && " · " + projects.find(project => project.id === task.project_id).name}
    </p>}
    {!linked && recordTypes.has(task.linked_entity_type) && <Link className="text-xs underline"
      to={"/workspace/tasks?type=" + task.linked_entity_type + "&record=" + encodeURIComponent(task.linked_entity_id)}>Tasks linked to this {task.linked_entity_type}</Link>}
    <select aria-label={"Status for " + task.title} className={field} value={task.status} disabled={busy}
      onChange={e => command("set_status", { task_id: task.id, status: e.target.value, previous_status: task.status })}>
      {Object.entries(taskStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  </article>;

  return <div className={(linkedRecordId ? "" : "plivex-tasks-page ") + "space-y-4"}>
    {!linkedRecordId && <header><h1 className="text-xl font-bold">{linked ? `Tasks for this ${type}` : "Projects and tasks"}</h1>
      {(linked || targetTask) && <Link to="/workspace/tasks" className="text-sm text-violet-700 underline">All tasks</Link>}
    </header>}
    <form onSubmit={create} className="task-surface task-create grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
      <label>Task title<input name="title" className={field} maxLength={160} required /></label>
      <label>Due date<input name="due_date" className={field} type="date" /></label>
      <label>Details<textarea name="description" className={field} maxLength={4000} /></label>
      <label>Priority<select name="priority" className={field} defaultValue="normal">
        {["low","normal","high","urgent"].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Project<select name="project_id" className={field}><option value="">No project</option>
        {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      {canAssign && <label>Assign to<select name="assignee" className={field}><option value="">Me</option>
        {members.filter(member => member.user_id && member.user_id !== user.id).map(member => <option key={member.user_id} value={member.user_id}>{member.name}</option>)}
      </select></label>}
      <Button type="submit" disabled={busy || !workspaceId}>Create task</Button>
    </form>
    {!linked && <ProjectExecutionPanel projects={projects} workspaceId={workspaceId} canManage={canAssign} onChanged={() => { setPage(0); setVersion(current => current + 1); }} />}
    {canAssign && !linked && <details className="task-surface task-project rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">New project</summary>
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (await command("create_project", Object.fromEntries(new FormData(form)))) form.reset();
      }}><label>Project name<input name="name" required maxLength={120} className={field} /></label>
        <Button disabled={busy}>Create project</Button></form>
    </details>}
    {!linked && canAssign && followUps !== null && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={followUps} disabled={busy}
        onChange={awaitable => {
          const enabled = awaitable.currentTarget.checked;
          command("set_invoice_followups", { enabled }).then(ok => { if (ok) setFollowUps(enabled); });
        }} />
      Create a task when an invoice is unpaid for three days past its due date
    </label>}
    <div className="task-toolbar flex flex-wrap items-end gap-2">
      <label>Search tasks<input type="search" maxLength={160} value={search} className={field} onChange={e => setSearch(e.target.value)} /></label>
      <label>Show<select className={field} value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">Visible tasks</option><option value="mine">My tasks</option><option value="overdue">My overdue tasks</option>
      </select></label>
      <Button variant="outline" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</Button>
      <Button variant="outline" aria-pressed={view === "list"} onClick={() => setView("list")}>List</Button>
      <Button variant="outline" onClick={() => { setPage(0); setVersion(current => current + 1); }}>Refresh</Button>
    </div>
    {notice && <p role="status" className="task-state task-success text-sm">{notice}</p>}
    {error && <p role="alert" className="task-state task-error text-sm text-red-700">{error}</p>}
    {loading ? <p role="status" className="task-state task-loading">Loading tasks…</p> : tasks.length === 0 ? <p className="task-state task-empty">No tasks to show.</p> :
      view === "list" ? <div className="space-y-2">{tasks.map(taskCard)}</div> :
      <div className="grid gap-3 sm:grid-cols-3">{Object.entries(taskStatuses).map(([key,label]) =>
        <section key={key} data-task-column={key} className="task-surface space-y-2 rounded-xl bg-slate-50 p-2">
          <h2 className="font-semibold">{label}</h2>{tasks.filter(task => task.status === key).map(taskCard)}
        </section>)}</div>}
    {hasMore && !loading && <Button variant="outline" disabled={busy} onClick={() => setPage(current => current + 1)}>Load next 200 tasks</Button>}
    {tasks.some(task => task.id === selected) && <section className="task-surface task-discussion space-y-2 rounded-xl border p-3" aria-label="Task discussion">
      <h2 className="font-semibold">Comments and watching</h2>
      {detailsError && <p role="alert">{detailsError}</p>}
      {comments.length === 0 && <p className="text-sm">No comments yet.</p>}
      {comments.map(comment => <p key={comment.id} className="whitespace-pre-wrap border-t py-2 text-sm">{comment.body}</p>)}
      <form className="space-y-2" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (await command("comment", { task_id: selected, body: new FormData(form).get("body") })) form.reset();
      }}><label>Comment<textarea name="body" required maxLength={2000} className={field} /></label>
        <Button disabled={busy}>Post comment</Button></form>
      <Button variant="outline" disabled={busy} onClick={() => command(watching ? "unwatch" : "watch", { task_id: selected })}>{watching ? "Stop watching" : "Watch task"}</Button>
    </section>}
  </div>;
}
