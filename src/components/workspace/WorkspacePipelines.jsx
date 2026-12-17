import PageShell from "@/components/PageShell";
import { ErrorState } from "@/components/ui/workspace";
import { useEffect,useRef,useState } from "react";
import { Link,useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { Button } from "@/components/ui/button";

const field="block w-full rounded-lg border p-2 text-sm";
const panel="space-y-3 rounded-xl border bg-white p-4";
const baseStages=[{name:"New",kind:"open",probability:10,required_fields:[]},{name:"Proposal",kind:"open",probability:50,required_fields:[]},{name:"Won",kind:"won",probability:100,required_fields:[]},{name:"Lost",kind:"lost",probability:0,required_fields:[]}];
const baseScoring={email:15,phone:20,company:15,requirement:20,value:20,followup:10};
const money=(value,currency)=>currency?new Intl.NumberFormat(undefined,{style:"currency",currency}).format(Number(value || 0)):"Currency missing";
const stageLabel=stage=>stage?.kind==="won" || /stage.*three.*one.*one.*100.*probability/i.test(stage?.name||"")?"Won (100%)":stage?.kind==="lost"?"Lost (0%)":stage?.name || "Open";
const stageGateFields=[["email","Email"],["phone","Phone"],["company","Company"],["requirement","Requirement"],["value","Positive deal value"],["next_follow_up_at","Next follow-up date"]];
function scenarioRows(deals=[]){
  const currencies=new Map();
  for(const deal of deals.filter(item=>item.kind==="open")){
    const code=deal.currency_code || "Unknown";
    const row=currencies.get(code)||{currency_code:code,pipeline:0,weighted:0,commit:0,best_case:0,deals:0};
    const value=Number(deal.value)||0, probability=Math.max(0,Math.min(100,Number(deal.probability)||0));
    row.pipeline+=value;row.weighted+=value*probability/100;row.deals+=1;
    if(probability>=80)row.commit+=value*probability/100;
    if(probability>=50)row.best_case+=value*probability/100;
    currencies.set(code,row);
  }
  return [...currencies.values()].sort((a,b)=>a.currency_code.localeCompare(b.currency_code));
}
function Forecast({report}) {
  return report?.currencies?.length?<ul>{report.currencies.map(row=><li key={row.currency_code || "unknown"}>{money(row.weighted,row.currency_code)} · {row.deals} deals</li>)}</ul>:<div><p>No open deals are available for this forecast yet.</p><Link className="mt-2 inline-flex rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white" to="/workspace">Open workspace to add a lead</Link></div>;
}
export function ForecastCard({ home = false, onRetry } = {}) {
  const {user}=useAuth();
  const [state,setState]=useState({});
  useEffect(()=>{let live=true;
    if (user?.workspace_id) supabase.rpc("main_workspace_pipeline_report",{p_workspace:user.workspace_id,p_pipeline:null}).then(r=>{if(live)setState(r);});
    return ()=>{live=false;};
  },[user?.workspace_id]);
  if (state?.error && home) return null;
  if (state?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className={panel}><h2 className="font-semibold">Sales forecast</h2>{state.error?<p>Forecast unavailable.</p>:state.data?<Forecast report={state.data}/>:<p>Checking forecast…</p>}{state.data?.deals?.filter(d=>d.kind==="open" && d.expected_close && d.expected_close<new Date().toISOString().slice(0,10)).slice(0,5).map(d=>
      <p key={d.lead_id}><Link to={"/workspace/pipelines?pipeline="+d.pipeline_id+"&lead="+d.lead_id}>{d.name} · expected close date passed on {d.expected_close}</Link></p>)}
    <Link to="/workspace/pipelines" className="text-violet-700 underline">Open pipelines</Link></section>;
}
function PipelineEditor({pipeline,members,onSave,busy}) {
  const [steps,setSteps]=useState(pipeline?.stages || baseStages);
  const [id]=useState(()=>pipeline?.id || crypto.randomUUID());
  const update=(index,values)=>setSteps(old=>old.map((s,i)=>index===i?{...s,...values}:s));
  return <details className={panel}><summary>{pipeline?"Edit pipeline":"New pipeline"}</summary><form className="space-y-3" onSubmit={async e=>{
    e.preventDefault();const f=new FormData(e.currentTarget);
    await onSave("main_workspace_configure_pipeline",{p_id:id,p_name:f.get("name"),p_stages:steps,
      p_scoring:Object.fromEntries(Object.keys(baseScoring).map(k=>[k,Number(f.get("score-"+k))])),p_pool:f.getAll("member"),p_capture:f.has("capture")},id);
  }}>
    <label>Pipeline name<input required maxLength={80} className={field} name="name" defaultValue={pipeline?.name}/></label>
    {steps.map((stage,i)=><fieldset key={i} className="grid gap-2 sm:grid-cols-3"><legend>{stageLabel(stage)}</legend>
      <label>Stage name<input className={field} required maxLength={48} value={stage.name} onChange={e=>update(i,{name:e.target.value})}/></label>
      <label>Outcome<select className={field} value={stage.kind} onChange={e=>update(i,{kind:e.target.value})}><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select></label>
      <label>Default probability %<input className={field} type="number" min={0} max={100} required value={stage.probability} onChange={e=>update(i,{probability:Number(e.target.value)})}/></label>
      <div className="sm:col-span-3"><p className="mb-1 text-xs font-semibold text-slate-600">Required before entering this stage</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{stageGateFields.map(([key,label])=><label key={key} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={(stage.required_fields||[]).includes(key)} onChange={e=>update(i,{required_fields:e.target.checked?[...(stage.required_fields||[]),key]:(stage.required_fields||[]).filter(item=>item!==key)})}/>{label}</label>)}</div></div>
      {i>0 && <button type="button" onClick={()=>setSteps(items=>items.filter((_,k)=>i!==k))}>Remove stage {i+1}</button>}
    </fieldset>)}
    <Button type="button" onClick={()=>setSteps(v=>[...v,{name:"",kind:"open",probability:0,required_fields:[]}])}>Add stage</Button>
    <fieldset><legend>Lead scoring points</legend><div className="grid grid-cols-2 gap-2">{Object.keys(baseScoring).map(k=><label key={k}>{k}<input className={field} type="number" min={0} max={99} required name={"score-"+k} defaultValue={pipeline?.scoring?.[k] ?? baseScoring[k]}/></label>)}</div></fieldset>
    <fieldset><legend>Rotate assignments between</legend>{members.map(m=><label key={m.user_id} className="block"><input type="checkbox" name="member" value={m.user_id} defaultChecked={pipeline?.assignment_pool?.includes(m.user_id)}/> {m.name}</label>)}</fieldset>
    <label className="block"><input type="checkbox" name="capture" defaultChecked={Boolean(pipeline?.capture_key)}/> Enable public lead form</label>
    <Button disabled={busy}>Save pipeline</Button></form></details>;
}
export default function WorkspacePipelines() {
  const {user}=useAuth(), ws=user?.workspace_id;
  const [params,setParams]=useSearchParams(), selected=params.get("pipeline");
  const [state,setState]=useState({loading:true}),[refresh,setRefresh]=useState(0);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  useEffect(()=>{
    if(!ws)return;let live=true;setState({loading:true});setError("");
    Promise.all([supabase.from("workspace_sales_pipelines").select("id,name,stages,scoring,assignment_pool,capture_key").eq("workspace_id",ws).order("name"),
      supabase.from("leads").select("id,name,email,phone,company,requirement,value,next_follow_up_at").eq("workspace_id",ws).order("name").limit(500),
      supabase.from("workspace_members").select("user_id,name").eq("workspace_id",ws).eq("status","active"),
      supabase.rpc("main_workspace_pipeline_report",{p_workspace:ws,p_pipeline:selected}),
      selected?supabase.rpc("main_workspace_pipeline_funnel",{p_workspace:ws,p_pipeline:selected}):{data:[]},
      supabase.from("lead_activities").select("lead_id,activity_type,body,created_at,created_by").eq("workspace_id",ws).eq("activity_type","stage_change").order("created_at",{ascending:false}).limit(50),
      supabase.from("workspace_sales_deals").select("lead_id,stage,expected_close,updated_at,pipeline_id").eq("workspace_id",ws).is("deleted_at",null).limit(500),
    ]).then(([p,l,m,r,f,h,d])=>{if(!live)return;
      if([p,l,m,r,f,h,d].some(x=>x.error))setError("Could not load pipeline records. Check your access or retry.");
      setState({pipelines:p.data||[],leads:l.data||[],members:m.data||[],report:r.data||{},funnel:f.data||[],history:h.data||[],deals:d.data||[]});});
    return ()=>{live=false;};
  },[ws,selected,refresh]);
  const keys=useRef(new Map());
  const save=async (rpc,values,next)=>{
    if(rpc==="main_workspace_save_deal"){
      const stage=pipelineForSave?.stages?.find(item=>item.name===values.p_stage);
      const lead=state.leads?.find(item=>item.id===values.p_lead);
      const missing=(stage?.required_fields||[]).filter(key=>key==="value"?!(Number(lead?.value)>0):!String(lead?.[key]??"").trim());
      if(missing.length){setError("This stage requires: "+missing.map(key=>stageGateFields.find(item=>item[0]===key)?.[1]||key).join(", ")+". Complete the lead details before moving the deal.");return;}
      if(stage?.kind==="lost" && !String(values.p_reason||"").trim()){setError("Add a Lost reason before closing this deal as Lost.");return;}
    }
    const key=JSON.stringify([ws,rpc,values]);
    if(rpc==="main_workspace_save_deal"){if(!keys.current.has(key))keys.current.set(key,crypto.randomUUID());values.p_key=keys.current.get(key); }
    setBusy(true);setError("");setNotice("");
    try {const {error:problem}=await supabase.rpc(rpc,{p_workspace:ws,...values});if(problem)throw problem;
      keys.current.delete(key);
      if(next)setParams({pipeline:next});setNotice("Saved.");setRefresh(v=>v+1);
    }catch(issue){setError(issue.message || "Could not save.");}finally{setBusy(false);}
  };
  const pipeline=state.pipelines?.find(p=>p.id===selected), pipelineForSave=pipeline, members=state.members||[],report=state.report||{};
  const leadName=id=>state.leads?.find(item=>item.id===id)?.name||"Lead";
  const today=new Date().toISOString().slice(0,10);
  const riskDeals=(state.deals||[]).filter(d=>(!selected||d.pipeline_id===selected) && (d.expected_close && d.expected_close<today || d.updated_at && Date.parse(d.updated_at)<Date.now()-14*86400000));
  const visibleHistory=(state.history||[]).filter(item=>!selected||report.deals?.some(deal=>deal.lead_id===item.lead_id));
  const owner=id=>members.find(m=>m.user_id===id)?.name || "Unassigned";
  const embeddable=pipeline?.capture_key && window.location.origin+"/lead-form/"+pipeline.capture_key;
  return <PageShell title="Sales pipelines" subtitle="Manage stages, deals and conversion forecasts." group="customers">
    {error && <p role="alert">{error} <button onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>}{notice && <p role="status">{notice}</p>}
    {state.loading?<p role="status">Loading pipelines…</p>:<>
      <label>View pipeline<select className={field} value={selected||""} onChange={e=>setParams(e.target.value?{pipeline:e.target.value}:{})}><option value="">All pipelines</option>{state.pipelines.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <PipelineEditor key={"new-"+refresh} members={members} busy={busy} onSave={save}/>
      {pipeline && <PipelineEditor key={pipeline.id+"-"+refresh} pipeline={pipeline} members={members} busy={busy} onSave={save}/>}
      {embeddable && <label>Embed lead form<textarea className={field} readOnly value={'<iframe src="'+embeddable+'" title="Contact sales" width="100%" height="440"></iframe>'}/></label>}
      {pipeline && <form className={panel} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);
        save("main_workspace_save_deal",{p_pipeline:selected,p_lead:f.get("lead"),p_stage:f.get("stage"),p_probability:f.get("probability")!==""?Number(f.get("probability")):null,
          p_close:f.get("close")||null,p_reason:f.get("reason")||null,p_owner:f.get("owner")||null,p_rotate:f.has("rotate")});}}>
        <h2 className="font-semibold">Update deal</h2>
        <label>Existing lead<select required name="lead" defaultValue={params.get("lead")||""} className={field}><option value="">Choose a lead</option>{state.leads.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>Deal stage<select name="stage" className={field}>{pipeline.stages.map(s=><option key={s.name} value={s.name}>{stageLabel(s)}</option>)}</select></label>
        <label>Win probability %<input name="probability" type="number" min={0} max={100} className={field} placeholder="Use stage default"/></label>
        <label>Expected close date<input name="close" type="date" className={field}/></label><label>Lost reason<input name="reason" maxLength={240} className={field}/></label>
        <label>Owner<select name="owner" className={field}><option value="">Keep current owner</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.name}</option>)}</select></label>
        <label className="block"><input type="checkbox" name="rotate"/> Assign next person in rotation</label><Button disabled={busy}>Save deal</Button></form>}
      {riskDeals.length>0 && <section className={panel}><h2 className="font-semibold">Deal risk and stagnation alerts</h2>{riskDeals.map(d=><p key={d.lead_id}>{leadName(d.lead_id)} · {d.expected_close&&d.expected_close<today?"Expected close date passed":"No stage update for 14+ days"} · Last update {new Date(d.updated_at).toLocaleDateString()}</p>)}</section>}
      {pipeline && <section className={panel}><h2 className="font-semibold">Stage-change audit history</h2>{!visibleHistory.length?<p>No stage changes recorded yet.</p>:visibleHistory.slice(0,30).map(item=><p key={item.created_at+item.lead_id}>{leadName(item.lead_id)} · {item.body} · {new Date(item.created_at).toLocaleString()}</p>)}</section>}
      <section className={panel}><h2 className="font-semibold">Weighted sales forecast</h2><p>Formula: deal value × win probability ÷ 100. Currency totals remain separate; no exchange-rate conversion is implied.</p><Forecast report={report}/>
        {scenarioRows(report.deals).length>0 && <div className="mt-3 space-y-3">{scenarioRows(report.deals).map(row=><article key={row.currency_code} className="rounded-lg border bg-slate-50 p-3"><h3 className="font-semibold">{row.currency_code}</h3><div className="mt-2 grid gap-2 sm:grid-cols-3"><p><span className="block text-xs text-slate-500">Commit (80%+ probability)</span><strong>{money(row.commit,row.currency_code)}</strong></p><p><span className="block text-xs text-slate-500">Best Case (50%+ probability)</span><strong>{money(row.best_case,row.currency_code)}</strong></p><p><span className="block text-xs text-slate-500">Pipeline (all open deal value)</span><strong>{money(row.pipeline,row.currency_code)}</strong></p></div></article>)}</div>}
        {report.deals?.map(d=><p key={d.lead_id}>{d.name} · {d.kind==="won"?"Won (100%)":d.kind==="lost"?"Lost (0%)":d.stage} · {money(d.value,d.currency_code)} × {d.probability}% · score {d.score}{d.expected_close?" · due "+d.expected_close:""}</p>)}
        {report.deals?.some(d=>d.kind==="open" && d.expected_close && d.expected_close<new Date().toISOString().slice(0,10)) && <aside className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Deal risk alerts</strong>{report.deals.filter(d=>d.kind==="open" && d.expected_close && d.expected_close<new Date().toISOString().slice(0,10)).map(d=><p key={d.lead_id}>{d.name}: expected close date passed ({d.expected_close}). Review the next action.</p>)}</aside>}</section>
      <section className={panel}><h2>Forecast by salesperson</h2>{!report.owners?.length?<p>No assigned deals.</p>:report.owners.map(r=><p key={String(r.owner_id)+r.currency_code}>{owner(r.owner_id)} · {money(r.weighted,r.currency_code)} · {r.deals} deals</p>)}</section>
      {pipeline && <section className={panel}><h2>Funnel conversion</h2>{state.funnel.map(r=><p key={r.stage}>{r.stage} · {r.entered} of {r.total} deals reached this stage ({r.total?Math.round(r.entered*100/r.total):0}%)</p>)}</section>}
      <section className={panel}><h2>Lost reasons</h2>{!report.losses?.length?<div><p>No lost deals recorded.</p><Link className="mt-2 inline-flex text-sm font-semibold text-blue-700 underline" to="/workspace">Open CRM workspace</Link></div>:report.losses.map(r=><p key={r.lost_reason}>{r.lost_reason} · {r.deals}</p>)}</section>
    </>}</PageShell>;
}
