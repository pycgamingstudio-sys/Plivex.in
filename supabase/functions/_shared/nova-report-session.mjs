import {growthReview} from "./nova-owner-review.mjs";
import {dueAnswer,dueQuestion,validDueSnapshot} from "./nova-due.mjs";

function requestFor(text,app){
  const q=String(text??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ").replace(/[?.!।]+$/,"");
  const due=dueQuestion(q);
  if(due)return {due,hi:due.hi};
  if(/^(?:morning owner brief|full owner review|review sales,? collections and stock|aaj ki puri report|aaj ki poori report|sales stock aur vasooli batao|आज की पूरी रिपोर्ट)$/.test(q))
    return {topic:"round",hi:/aaj|आज|vasooli/.test(q)};
  if(/^(?:today['’]s priorities|top 3 priorities|owner priorities|aaj ke (?:3|teen) (?:kaam|priority|priorities)|आज के तीन काम)$/.test(q))
    return {topic:"priorities",hi:/aaj|आज/.test(q)};
  if(/^(?:forget linked report|linked report bhool jao|linked report hatao)$/.test(q))
    return {operation:"clear",hi:!q.startsWith("forget")};
  const other=app?"whatsapp":"app";
  if([other+" wali report",other+" wali report dikhao",other+" ki report kholo","resume "+other+" report","show my last "+other+" report"].includes(q))
    return {operation:"resume",hi:q.startsWith(other)};
  return null;
}

function priorities(data,hi){
  const rows=[];
  if(data.late)rows.push(hi?data.late+" overdue bills. Follow-up se pehle receipts aur disputes milayein.":data.late+" overdue invoices. Match receipts and disputes before following up.");
  if(data.undated)rows.push(hi?data.undated+" bills ki due date missing hai. Terms check karein.":data.undated+" invoices lack dates. Check agreed terms.");
  if(data.d7)rows.push(hi?data.d7+" bills 7 din mein due hain. Customer se expected date confirm karein.":data.d7+" due within 7 days. Confirm expected dates with customers.");
  if(data.d30>data.d7)rows.push(hi?(data.d30-data.d7)+" bills din 8–30 mein due hain. Review schedule banayein.":(data.d30-data.d7)+" due on days 8–30. Plan the next review.");
  if(!rows.length)rows.push(hi?"30 din ke andar koi turant collection priority nahi mili. Bank entries alag se check karein.":"No immediate collection priority in the next 30 days. Check bank movements separately.");
  return [data.currency+" · "+data.asOf+" · "+(hi?"Vasooli ki priorities":"Collection priorities"),...rows.slice(0,3).map((v,i)=>(i+1)+". "+v)].join("\n");
}

// Both channels fetch fresh authorized data. The remembered value can only select a report.
export async function reportSession(text,scope,admin,reader){
  const app=scope.channel==="app";
  const request=requestFor(text,app);
  if(!request)return null;
  const hi=request.hi;
  const params=app?{w:scope.workspaceId,actor:scope.userId,link_key:null,event_key:null}:
    {w:null,actor:null,link_key:scope.link,event_key:scope.event};
  async function memory(operation,topic=null){
    try{
      const result=await admin.rpc("nova_report_continuity",{...params,operation,topic});
      return result.error?null:result.data;
    }catch{return null;}
  }
  if(request.operation==="clear"){
    const ok=await memory("clear")==="cleared";
    return {reply:ok?(hi?"Dono channels ka linked report shortcut hata diya.":"Cleared the report shortcut on both channels."):
      (hi?"Shortcut hatna verify nahi hua.":"I could not confirm removal.")};
  }
  const resumed=request.operation==="resume";
  const topic=resumed?await memory("resume"):request.topic;
  if(resumed&&!["due","due7","due30","due90","priorities","round"].includes(topic))
    return {reply:hi?"Pichhle 15 minutes ki linked report nahi mili. ‘Invoice due calendar’ likhein.":"No recent linked report found. Try “Invoice due calendar” on the other channel within 15 minutes."};
  const due=request.due??{hi,days:Number(topic?.slice(3))||0};
  let data=null;
  try{
    const r=await reader.rpc(topic==="round"?"nova_owner_round":"nova_due_windows",{p_workspace_id:params.w,p_link:params.link_key,p_event:params.event_key});
    if(!r.error&&(app||r.data?.role===scope.role))data=r.data;
  }catch{/* Never substitute a stale count. */}
  const answer=dueAnswer(due,data);
  if(!validDueSnapshot(data))return {reply:answer};
  if(!resumed&&!due.metric)await memory("remember",topic||("due"+(due.days||"")));
  if(topic==="round"){
    const rows=Array.isArray(data.monthly)?data.monthly.filter(row=>row?.currency===data.currency):[];
    const sales=growthReview({verified:true,ok:true,as_of_date:data.asOf,sales:{monthly:rows}},hi?"hi":"en");
    const parts=[priorities(data,hi),sales];
    if(data.role!=="accountant"){
      const stock=data.lowStock;
      if(Number.isSafeInteger(stock)&&stock>=0){
        parts.push((hi?"Reorder level par ya neeche ":"Stock items at or below reorder level ")+stock+
          (stock?(hi?". Order se pehle incoming stock milayein.":". Check inbound orders before buying."):""));
      }else parts.push(hi?"Stock verify nahi hua.":"Stock count unavailable.");
    }
    return {reply:parts.join("\n\n"),role:data.role};
  }
  return {reply:topic==="priorities"?priorities(data,hi):answer,role:data.role};
}
