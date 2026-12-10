import {useCallback,useEffect,useState} from "react";
import {Bot,Play,RefreshCw,Square} from "lucide-react";
import type {AgentWorkflow,NovaAdapter} from "./types";

export function AgentRunsView({adapter}:{adapter:NovaAdapter}) {
  const [workflows,setWorkflows]=useState<AgentWorkflow[]>([]);
  const [kind,setKind]=useState<"workspace_health_review"|"document_search">("workspace_health_review");
  const [query,setQuery]=useState("");
  const [busyId,setBusyId]=useState("");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  const refresh=useCallback(async()=>{
    if(!adapter.listAgentWorkflows)return;
    setError("");
    try{setWorkflows(await adapter.listAgentWorkflows());}
    catch(e){setError(String((e as Error).message||"Could not load specialist workflows."));}
  },[adapter]);
  useEffect(()=>{void refresh();},[refresh]);

  async function createWorkflow(){
    if(!adapter.createAgentWorkflow)return;
    if(kind==="document_search"&&!query.trim())return;
    setBusyId("new");setError("");setMessage("");
    try{
      const steps=kind==="document_search"
        ? [{type:"document_search",inputRef:query.trim()}]
        : [{type:"workspace_summary",inputRef:"main_workspace"},{type:"inventory_alerts",inputRef:"low_stock"}];
      await adapter.createAgentWorkflow({
        workflowType:kind,
        steps,
        idempotencyKey:crypto.randomUUID(),
        deadlineMs:60*60*1000,
      });
      setQuery("");
      setMessage("Specialist workflow saved. Run its steps below.");
      await refresh();
    }catch(e){setError(String((e as Error).message||"Could not create specialist workflow."));}
    finally{setBusyId("");}
  }

  async function runNext(workflow:AgentWorkflow){
    if(!adapter.runAgentWorkflow)return;
    setBusyId(workflow.id);setError("");setMessage("");
    try{
      const result=await adapter.runAgentWorkflow(workflow.id,workflow.version) as any;
      setMessage(result?.workflow?.status==="failed"?"Workflow deadline expired before the next step could run.":result?.stepResult?.summary||"Specialist step completed.");
      await refresh();
    }catch(e){setError(String((e as Error).message||"Specialist step failed."));}
    finally{setBusyId("");}
  }

  async function cancel(workflow:AgentWorkflow){
    if(!adapter.cancelAgentWorkflow)return;
    setBusyId(workflow.id);setError("");setMessage("");
    try{await adapter.cancelAgentWorkflow(workflow.id,workflow.version);setMessage("Workflow cancelled.");await refresh();}
    catch(e){setError(String((e as Error).message||"Workflow could not be cancelled."));}
    finally{setBusyId("");}
  }

  if(!adapter.listAgentWorkflows||!adapter.createAgentWorkflow)return <div className="nv-page"><p className="nv-empty">Specialist workflows are not connected to this workspace.</p></div>;
  const labels:Record<string,string>={workspace_summary:"Workspace summary",document_search:"Opted-in document search",inventory_alerts:"Low-stock review"};
  return <div className="nv-page">
    <div className="nv-row"><Bot size={20}/><h3 style={{flex:1}}>Specialist agents</h3><button className="nv-link" onClick={()=>void refresh()}><RefreshCw size={15}/> Refresh</button></div>
    <p className="nv-muted">Bounded, resumable read-only workflows. Each step runs on the server and stores a checkpoint; business writes still require the existing confirmation flow.</p>
    <div className="nv-card">
      <b>Start a specialist workflow</b>
      <select className="nv-in" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
        <option value="workspace_health_review">Workspace health review</option>
        <option value="document_search">Search opted-in documents</option>
      </select>
      {kind==="document_search"&&<input className="nv-in" value={query} maxLength={120} onChange={e=>setQuery(e.target.value)} placeholder="What should Nova find in your opted-in documents?"/>}
      <button className="nv-btn" disabled={busyId==="new"||(kind==="document_search"&&!query.trim())} onClick={()=>void createWorkflow()}>{busyId==="new"?"Creating…":"Create workflow"}</button>
    </div>
    {error&&<div className="nv-status bad" role="alert">{error}</div>}
    {message&&<div className="nv-status">{message}</div>}
    {!workflows.length&&!error&&<p className="nv-empty">No specialist workflows yet.</p>}
    {workflows.map(workflow=>{
      const steps=workflow.checkpoint?.steps||[];
      const results=workflow.checkpoint?.results||[];
      const next=steps[workflow.current_step];
      const active=["ready","running","awaiting_approval"].includes(workflow.status);
      return <div key={workflow.id} className="nv-card">
        <div className="nv-row"><b style={{flex:1}}>{workflow.workflow_type.replaceAll("_"," ")}</b><small className="nv-cap">{workflow.status}</small></div>
        <p className="nv-muted">{workflow.current_step} of {steps.length||"?"} steps completed · version {workflow.version}</p>
        {steps.map(step=><div key={step.id} className="nv-row"><span style={{flex:1}}>{labels[step.type]||step.type}</span><small className="nv-muted">{step.status}</small></div>)}
        {results.map(result=><div key={result.stepId} className="nv-status"><b>{labels[result.type]||result.type}:</b> {result.summary}</div>)}
        <div className="nv-row">
          {workflow.status==="ready"&&next&&<button className="nv-btn" disabled={!!busyId} onClick={()=>void runNext(workflow)}><Play size={15}/>{busyId===workflow.id?"Running…":"Run next step"}</button>}
          {active&&<button className="nv-btn ghost" disabled={!!busyId} onClick={()=>void cancel(workflow)}><Square size={14}/>Cancel</button>}
        </div>
        <small className="nv-muted">Deadline {new Date(workflow.deadline_at).toLocaleString()}</small>
      </div>;
    })}
  </div>;
}
