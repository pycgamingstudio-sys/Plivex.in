const commands = new Map([
  ["which deals are likely to close","which_deals_likely_to_close"],
  ["suggest next sales action","suggest_next_action"],
  ["summarize pipeline","summarize_pipeline"],
]);
export const pipelineIntent=message=>commands.get(String(message || "").trim().toLowerCase().replace(/[.!?]$/,"")) || null;
export function pipelineReply(tool,report,today=new Date().toISOString().slice(0,10)) {
  if (!report) return "The pipeline report is unavailable to your account.";
  const open=(report.deals || []).filter(d=>d.kind==="open");
  if (tool==="summarize_pipeline") return report.currencies?.length?
    report.currencies.map(r=>(r.currency_code || "Currency missing")+" "+Number(r.weighted || 0).toFixed(2)+" weighted open forecast · "+r.deals+" deals").join("\n"):"No pipeline deals yet.";
  const ordered=open.slice().sort((a,b)=>b.probability-a.probability || (a.expected_close || "9999").localeCompare(b.expected_close || "9999"));
  if (!ordered.length) return "There are no open deals.";
  if (tool==="which_deals_likely_to_close") return ordered.slice(0,5).map(d=>d.name+" · "+d.probability+"% recorded win probability"+(d.expected_close?" · expected "+d.expected_close:"")).join("\n");
  const late=ordered.filter(d=>d.expected_close && d.expected_close<today).sort((a,b)=>a.expected_close.localeCompare(b.expected_close))[0];
  return late?"Follow up on "+late.name+". Its expected close date was "+late.expected_close+".":"Review the next step with "+ordered[0].name+", the open deal with the highest recorded win probability.";
}
