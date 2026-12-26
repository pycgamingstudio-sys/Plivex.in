import { Boxes, FileText, Infinity as Unlimited, Sparkles, Users } from "lucide-react";
import { meter, monthly } from "@/lib/billing/registry.mjs";

const icons = {documents: FileText, stock: Boxes, clients: Users, nova: Sparkles};

export default function UsageMeter({resource, label, usage, limits, compact=false}) {
  const used=usage?.[resource], cap=limits?.[resource];
  const valid=Number.isFinite(used) && used>=0;
  const finite=valid && Number.isFinite(cap) && cap>0;
  const resets=monthly.includes(resource);
  const { warning,remaining }=finite ? meter(cap,used,resets) : {};
  const detail=!valid ? "Checking usage" : cap===-1 ? "Unlimited" : cap===0 ? "Not included" :
    !finite ? "Allowance unavailable" : used<cap ? (cap-used).toLocaleString()+" remaining" :
    remaining>0 ? remaining+" left in grace" : "New additions paused";
  const percent=finite ? Math.min(100,100*used/cap) : 0;
  const progress=finite ? {role:"progressbar","aria-label":label,"aria-valuemin":0,
    "aria-valuemax":cap,"aria-valuenow":Math.min(used,cap),"aria-valuetext":used+" of "+cap+" · "+detail} : {};
  const Icon=icons[resource]||FileText;
  const color=warning ? "text-amber-600" : "text-[#245cdb]";
  const value=<span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">
    {valid ? used.toLocaleString() : "—"}{finite && <span className="text-xs font-normal text-slate-500"> / {cap.toLocaleString()}</span>}
  </span>;
  const info=<span className={"inline-flex items-center gap-1 text-xs "+(warning?"text-amber-800":"text-slate-500")}>
    {valid&&cap===-1&&<Unlimited aria-hidden className="h-4 w-4 text-blue-600"/>}{detail}
  </span>;
  if(compact)return <div className="min-w-0 py-3.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm">
      <span className="font-medium text-slate-700">{label}</span>{value}
    </div>
    {finite ? <div {...progress} className="mt-2 h-[5px] overflow-hidden rounded-full bg-[#eaf0fa]">
      <div className={"h-full rounded-full bg-current "+color} style={{width:percent+"%"}}/>
    </div> : info}
    {warning&&<p role="status" className="mt-2 text-xs leading-5 text-amber-800">{detail}. Upgrade, request a pack{resets?" or wait for reset":""}. Existing records remain available.</p>}
  </div>;
  return <article className="min-w-0 rounded-2xl border border-[#e1e8f4] bg-white p-3 shadow-[0_3px_12px_rgba(38,68,121,.04)] sm:p-4">
    <div className="flex min-h-8 items-center gap-2 text-xs font-medium sm:min-h-5 leading-4 text-slate-600 sm:text-sm">
      <Icon aria-hidden className="h-4 w-4 shrink-0 text-blue-600"/>{label}
    </div>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
      <div className="flex flex-col items-start gap-1 text-xl tracking-tight sm:text-2xl">{value}{info}</div>
      {finite&&<svg {...progress} viewBox="0 0 40 40" className={"h-8 w-8 shrink-0 sm:h-11 sm:w-11 "+color} fill="none" strokeWidth="3.5">
        <circle cx="20" cy="20" r="17" stroke="#eaf0fa"/>
        {percent>0&&<circle cx="20" cy="20" r="17" pathLength="100" stroke="currentColor" strokeLinecap="round" strokeDasharray={percent+" 100"} transform="rotate(-90 20 20)"/>}
      </svg>}
    </div>
  </article>;
}
