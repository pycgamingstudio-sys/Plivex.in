import { meter, monthly } from "@/lib/billing/registry.mjs";

export default function UsageMeter({ resource, label, usage, limits }) {
  const used=usage?.[resource], cap=limits?.[resource];
  const valid=Number.isFinite(used) && used>=0;
  const finite=valid && Number.isFinite(cap) && cap>0;
  const { warning,remaining }=finite ? meter(cap,used,monthly.includes(resource)) : {};
  const detail=!valid ? "Checking usage" : cap===-1 ? "Unlimited" : cap===0 ? "Not included" :
    !finite ? "Allowance unavailable" : used<cap ? (cap-used).toLocaleString()+" remaining" :
    remaining>0 ? remaining+" left in grace" : "New additions paused";
  return <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-800">
    <div className="flex flex-wrap justify-between gap-1"><span>{label}</span>
      <strong className="tabular-nums">{valid && used.toLocaleString()}{finite && " / "+cap.toLocaleString()}</strong>
    </div>
    {finite && <progress aria-label={label} className={"mt-2 h-2 w-full "+(warning?"accent-amber-600":"accent-blue-700")} max={cap} value={Math.min(used,cap)}/>}
    <p className={"mt-1 text-xs "+(warning?"text-amber-800":"text-slate-500")}>{detail}</p>
  </div>;
}
