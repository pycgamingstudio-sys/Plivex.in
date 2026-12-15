import { findModules } from "@/lib/moduleRegistry";
import { useModuleDirectory } from "@/lib/useModuleDirectory";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { supabase } from "@/api/backendClient";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const sources = [
  { table: "workspace_import_batches", column: "name", param: "batch", route: "/workspace/import", label: "Import" },
  { table: "workspace_hr_employees", column: "name", param: "employee", route: "/workspace/hr", label: "Employee" },
  { table: "workspace_marketing_campaigns", column: "name", param: "campaign", route: "/workspace/campaigns", label: "Campaign" },
  { table: "workspace_sales_pipelines", column: "name", param: "pipeline", route: "/workspace/pipelines", label: "Pipeline" },
  { table: "workspace_contracts", column: "title", param: "contract", route: "/workspace/contracts", label: "Contract" },
  { table: "workspace_support_tickets", column: "subject", param: "ticket", route: "/workspace/support", label: "Ticket" },
  { table: "workspace_tasks", column: "title", param: "task", route: "/workspace/tasks", label: "Task" },
];

export default function WorkspaceSearch({ workspaceId, features, controlsAuthorized }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [result, setResult] = useState({ rows: [], busy: false, error: false });
  const navigate = useNavigate();
  useEffect(() => {
    const shortcut = event => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || event.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const { items, ready, openPaywall } = useModuleDirectory(features, controlsAuthorized);
  const matches = ready && term.trim().length >= 2 ? findModules(term, items).slice(0, 8) : [];
  function openModule(item) {
    setOpen(false);
    setTerm("");
    if (item.locked || item.id === "billing") openPaywall();
    else navigate(item.route, { state: item.state });
  }

  useEffect(() => {
    let active = true;
    if (!open || !workspaceId || term.trim().length < 2) return;
    setResult({ rows: [], busy: true, error: false });
    const timer = window.setTimeout(async () => {
      const pattern = "%" + term.trim().replace(/[\\%_]/g, "\\$&") + "%";
      const responses = await Promise.all(sources.map(async source => {
        const { data, error } = await supabase.from(source.table).select("id," + source.column)
          .eq("workspace_id", workspaceId).ilike(source.column, pattern).order(source.column).limit(8);
        return { rows: (data || []).map(record => ({ id: record.id, title: record[source.column], source })), error };
      }));
      const automation=await supabase.rpc("main_workspace_automation_summary",{w:workspaceId,term:term.trim()});
      if (!automation.error && Array.isArray(automation.data?.rules)) responses.push({error:null,rows:automation.data.rules.map(rule=>({
        id:rule.id,title:rule.name,source:{table:"automation",route:"/platform/integrations/automation-rules",param:"rule",label:"Automation"},
      }))});
      if (active) setResult({ rows: responses.flatMap(item => item.rows), busy: false, error: responses.some(item => item.error) });
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, workspaceId, term]);

  return <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) setTerm(""); }}>
    <DialogTrigger asChild><button type="button" aria-label="Search workspace"
      className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-3 rounded-xl border bg-card px-2 text-sm text-foreground hover:bg-muted lg:px-4"><Search aria-hidden="true" size={18} /><span className="hidden lg:inline">Search apps and records</span><kbd className="hidden text-xs lg:inline">Ctrl K</kbd></button></DialogTrigger>
    <DialogContent aria-describedby={undefined} className="w-[calc(100%-2rem)] rounded-xl max-h-[85dvh] overflow-y-auto">
      <DialogTitle>Search workspace</DialogTitle>
      <label className="text-sm">Search by name or title
        <input className="mt-1 block w-full rounded-lg border p-2" type="search" autoFocus maxLength={160}
          value={term} onChange={event => setTerm(event.target.value)} /></label>
      {term.trim().length >= 2 && <div aria-live="polite" className="space-y-1 text-sm">
        {matches.map(item => <button type="button" key={item.id} disabled={!item.enabled && !item.locked}
          className="block min-h-11 w-full rounded-lg border p-2 text-left" onClick={() => openModule(item)}>
          {item.label} <span className="text-xs">· {item.locked ? "Available in Pro" : item.enabled ? "App" : "Enable in feature library"}</span>
        </button>)}
        {result.busy ? <p>Searching…</p> : result.error ? <p>Could not search. Try again.</p> :
          result.rows.length === 0 && matches.length === 0 ? <p>No matches you can access.</p> :
          result.rows.map(item => <button type="button" key={item.source.table + item.id} className="block w-full rounded-lg border p-2 text-left"
            onClick={() => { setOpen(false); setTerm(""); navigate(item.source.route + "?" + item.source.param + "=" + encodeURIComponent(item.id)); }}>
            {item.title} <span className="text-xs text-slate-500">· {item.source.label}</span>
          </button>)}
      </div>}
    </DialogContent>
  </Dialog>;
}
