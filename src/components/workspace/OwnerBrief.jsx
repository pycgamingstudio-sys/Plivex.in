import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {supabase} from "@/api/backendClient";
import {useAuth} from "@/lib/AuthContext";

const amount=(value,currency,minor=false)=>{
  const formatter=new Intl.NumberFormat(undefined,{style:"currency",currency});
  return formatter.format(Number(value)/(minor?10**formatter.resolvedOptions().maximumFractionDigits:1));
};
export default function OwnerBrief({ home = false } = {}){
  const {user}=useAuth();const [brief,setBrief]=useState(null),[error,setError]=useState(""),[reload,refresh]=useState(0);
  useEffect(()=>{
    if(!user?.workspace_id || !["admin","manager"].includes(user.role))return;let live=true;
    supabase.rpc("main_workspace_owner_brief",{w:user.workspace_id}).then(({data,error})=>{
      if(!live)return;setBrief(data);setError(error?"Could not load the owner brief.":"");
    });return()=>{live=false;};
  },[user?.workspace_id,user?.role,reload]);
  if(!["admin","manager"].includes(user?.role))return null;
  if(home && error)return null;
  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <h2 className="font-semibold">Owner brief {brief?.day&&"· "+brief.day}</h2>
    {error?<p role="alert">{error} <button onClick={()=>refresh(n=>n+1)}>Retry</button></p>:!brief?<p>Loading daily summary…</p>:<>
      <ul className="space-y-1 text-sm">
        {brief.cash&&<li><Link to="/workspace/reports">Cash in Books · {amount(brief.cash.closing_cash,brief.cash.currency)}</Link></li>}
        {brief.overdue_invoices_minor&&<li><Link to="/invoice-history">Overdue invoice balances · {Object.entries(brief.overdue_invoices_minor).map(([c,v])=>amount(v,c,true)).join(", ")||"None"}</Link></li>}
        {brief.tasks!==null&&<li><Link to="/workspace/tasks">{brief.tasks} tasks past their due date</Link></li>}
        {brief.tickets&&<li><Link to="/workspace/support">{brief.tickets.open} open tickets · {brief.tickets.late} past SLA</Link></li>}
        {brief.stock!==null&&<li><Link to="/workspace/stock">{brief.stock} products at or below their low stock threshold</Link></li>}
        {brief.forecast?.map(row=>row.currency_code&&<li key={row.currency_code}><Link to="/workspace/pipelines">Weighted pipeline · {amount(row.weighted||0,row.currency_code)}</Link></li>)}
        {brief.payroll!==null&&<li><Link to="/workspace/hr">{brief.payroll} payroll runs awaiting completion</Link></li>}
      </ul>
      {brief.alerts?.length>0&&<ul className="space-y-1 text-sm">{brief.alerts.map(a=><li key={a.id}><Link to={a.category==="expense"?"/workspace/purchase?expense="+encodeURIComponent(a.id):"/invoice-history?invoice="+encodeURIComponent(a.id)}>{a.number} · {a.reason}</Link></li>)}</ul>}
    </>}
  </section>;
}
