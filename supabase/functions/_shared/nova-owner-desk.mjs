import {businessReview} from "./assistant-business-review.mjs";
import {reportSession} from "./nova-report-session.mjs";
import {taskWorkspaceDate} from "./assistant-task-tools.mjs";

export function deskIntent(input){
  const q=String(input??"").trim().toLowerCase().replace(/[.!?।]+$/,"").replace(/\s+/g," ");
  if(/^(?:run owner review|review my whole business|full business review|what needs my attention today|check all departments)$/.test(q))return "en";
  if(/^(?:mera pura business dekho|pura business check karo|sab department ki report do|aaj mujhe kya dekhna chahiye|पूरा बिजनेस देखो|आज क्या देखना चाहिए)$/.test(q))return "hi";
  return null;
}

// Only aggregate evidence from the authenticated reader enters the reply.
// Parallel sections fail independently. No approval or contact is triggered.
export async function runDesk({reader,admin,workspaceId,userId,country,lang}){
  const hi=lang==="hi";
  const missing=hi?"Verify nahi hua":"Unavailable";
  if(!workspaceId||!userId)return missing;
  const day=taskWorkspaceDate(country);
  const scope={channel:"app",workspaceId,userId};
  const [owner,operations,pipeline,automation]=await Promise.allSettled([
    reportSession(hi?"aaj ki poori report":"morning owner brief",scope,admin,reader),
    businessReview(reader,workspaceId,userId,{hindi:hi,preview:false},new Date(day+"T12:00:00Z")),
    reader.rpc("main_workspace_pipeline_report",{p_workspace:workspaceId,p_pipeline:null}),
    reader.rpc("main_workspace_automation_summary",{w:workspaceId})
  ]);
  const read=result=>result.status==="fulfilled"&&!result.value?.error?result.value?.data:null;
  const deals=read(pipeline)?.deals;
  const notices=read(automation);
  const lines=[owner.status==="fulfilled"?owner.value?.reply||missing:missing,
    (hi?"Kaam aur operations":"Operations")+" · "+day,
    operations.status==="fulfilled"?operations.value:missing];
  if(Array.isArray(deals)){
    const open=deals.filter(d=>d?.kind==="open");
    const late=open.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d.expected_close)&&d.expected_close<day);
    lines.push((hi?"CRM mein dikh rahe open deals ":"CRM · visible open deals ")+open.length+
      (hi?" · close date nikal gayi ":" · past expected close ")+late.length);
    if(late.length)lines.push(hi?"Sales lead se sabse purane deal ka agla kadam aur nayi date maangein.":"Ask sales for the blocker and revised date on the oldest overdue deal.");
  }else lines.push("CRM · "+missing);
  if([notices?.retrying,notices?.needs_review].every(v=>Number.isSafeInteger(v)&&v>=0)){
    lines.push("Automation · "+notices.retrying+" retrying · "+notices.needs_review+" for review");
    if(notices.needs_review)lines.push(hi?"Dobara chalane se pehle pichhla result check karein.":"Check the last delivery result before retrying any flagged operation.");
  }else lines.push("Automation · "+missing);
  lines.push(hi?"Sirf aapke access wale records. Koi message ya payment nahi bheja.":"Visible records only. No messages or payments sent.");
  return lines.join("\n");
}
