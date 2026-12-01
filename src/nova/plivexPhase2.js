import { supabase } from "@/api/backendClient";
// Phase 2 read-only data. Every query is scoped to the active Main Workspace and relies on RLS.
const ymd = (d) => d.toLocaleDateString("en-CA");
const q = (t, cols, ws) => supabase.from(t).select(cols).eq("workspace_id", ws);
const soft = (...rs) => { const failed=rs.filter((r)=>r.error); if(failed.length===rs.length) throw new Error(failed[0].error.message || "Request failed"); };
const money = (n, cur) => { try { return new Intl.NumberFormat(undefined, { style:"currency", currency:cur||"INR", maximumFractionDigits:0 }).format(n); } catch { return `${cur||""} ${Math.round(n)}`; } };
const open = (s) => !["paid","cancelled","void"].includes(String(s||"").toLowerCase());
const waPhone = (raw, cc) => { const text=String(raw||"").trim(); let d=text.replace(/\D/g,""); if(!d)return null; if(d.startsWith("00"))d=d.slice(2); else if(!text.startsWith("+")&&d.length<=10&&cc)d=String(cc).replace(/\D/g,"")+d.replace(/^0+/,""); return d.length>=8&&d.length<=15?d:null; };

export async function loadTasks({workspaceId}) {
  if(!workspaceId) throw new Error("Main Workspace could not be verified.");
  const now=new Date(), today=ymd(now), soon=ymd(new Date(now.getTime()+3*864e5));
  const [inv,exp,stk,rem,cli,bp,ws]=await Promise.all([
    q("invoices","id,number,client_id,client_name,due_date,status,total,currency,is_draft",workspaceId).eq("is_draft",false).limit(1000),
    q("expenses","id,vendor,amount,date,status,currency_code",workspaceId).in("status",["Pending","Unpaid"]).limit(200),
    q("stock","id,name,quantity,low_stock",workspaceId).limit(1000),
    q("invoice_reminder_events","id,invoice_id,stage,failure_reason,created_at",workspaceId).not("failure_reason","is",null).order("created_at",{ascending:false}).limit(10),
    q("clients","id,name,phone",workspaceId).limit(2000),
    q("business_profile","name",workspaceId).limit(1).maybeSingle(),
    q("workspace_settings","phone_country_code",workspaceId).maybeSingle(),
  ]);
  soft(inv,exp,stk,rem,cli,bp,ws);
  const phones=new Map((cli.data||[]).map(c=>[c.id,c.phone])), byInv=new Map((inv.data||[]).map(r=>[r.id,r]));
  const biz=bp.data?.name||"", days=d=>Math.max(0,Math.round((new Date(today)-new Date(d))/864e5)), tasks=[];
  (inv.data||[]).filter(r=>open(r.status)&&r.due_date&&r.due_date<today).sort((a,b)=>a.due_date.localeCompare(b.due_date)).forEach(r=>{
    const amt=money(r.total,r.currency);
    tasks.push({id:`od-${r.id}`,kind:"overdue",severity:"high",title:`${r.number} · ${r.client_name}`,detail:`${amt} · ${days(r.due_date)} days overdue`,prompt:`Invoice ${r.number} ke liye payment reminder banao`,phone:waPhone(phones.get(r.client_id),ws.data?.phone_country_code),waText:`Hello ${r.client_name}, a gentle reminder that invoice ${r.number} for ${amt} was due on ${r.due_date}. Please let us know when we can expect the payment. Thank you.${biz?" - "+biz:""}`});
  });
  (inv.data||[]).filter(r=>open(r.status)&&r.due_date&&r.due_date>=today&&r.due_date<=soon).forEach(r=>tasks.push({id:`ds-${r.id}`,kind:"due-soon",severity:"normal",title:`${r.number} · ${r.client_name}`,detail:`${money(r.total,r.currency)} · due ${r.due_date}`,prompt:`Invoice ${r.number} ke baare mein batao`}));
  (exp.data||[]).forEach(r=>tasks.push({id:`ex-${r.id}`,kind:"expense",severity:"normal",title:`Pay ${r.vendor||"vendor"}`,detail:`${money(r.amount,r.currency_code)} · ${String(r.status).toLowerCase()}`,prompt:`${r.vendor||"Is vendor"} ka expense paid mark karna hai`}));
  const low=(stk.data||[]).filter(r=>Number(r.low_stock)>0&&Number(r.quantity)<=Number(r.low_stock));
  if(low.length)tasks.push({id:"stock-low",kind:"stock",severity:"normal",title:`${low.length} items low on stock`,detail:low.slice(0,3).map(r=>r.name).join(", ")+(low.length>3?"…":""),prompt:"Low stock products dikhao aur purchase order ka suggestion do"});
  (rem.data||[]).forEach(r=>{const i=byInv.get(r.invoice_id);tasks.push({id:`rf-${r.id}`,kind:"reminder-failed",severity:"high",title:`Reminder not sent${i?" · "+i.number:""}`,detail:String(r.failure_reason).slice(0,80),prompt:`Invoice ${i?.number||""} ka reminder fail hua, kya karein?`});});
  return tasks.slice(0,40);
}

export async function searchAll({workspaceId,query}) {
  const t=String(query||"").replace(/[,()%*\\"'`]/g," ").trim().slice(0,40);
  if(t.length<2)return [];
  const like=`%${t}%`;
  const [c,i,s]=await Promise.all([
    q("clients","id,name,company,phone,email",workspaceId).or(`name.ilike.${like},company.ilike.${like},phone.ilike.${like},email.ilike.${like}`).limit(5),
    q("invoices","id,number,client_name,total,currency,status",workspaceId).or(`number.ilike.${like},client_name.ilike.${like}`).limit(5),
    q("stock","id,name,sku,quantity,unit",workspaceId).or(`name.ilike.${like},sku.ilike.${like},barcode.ilike.${like}`).limit(5),
  ]);
  soft(c,i,s);
  return [
    ...(c.data||[]).map(r=>({id:r.id,kind:"client",title:r.name+(r.company?` (${r.company})`:""),sub:[r.phone,r.email].filter(Boolean).join(" · "),prompt:`${r.name} ke baare mein batao: pending invoices aur last payment`})),
    ...(i.data||[]).map(r=>({id:r.id,kind:"invoice",title:`Invoice ${r.number}`,sub:`${r.client_name} · ${money(r.total,r.currency)} · ${r.status}`,prompt:`Invoice ${r.number} ke baare mein batao`})),
    ...(s.data||[]).map(r=>({id:r.id,kind:"stock",title:r.name,sub:`${r.quantity} ${r.unit||""}${r.sku?" · "+r.sku:""}`,prompt:`${r.name} ka stock aur reorder status batao`})),
  ];
}

export async function loadActivity({workspaceId}) {
  const [inv,rem,quo,exp]=await Promise.all([
    q("invoices","id,number,client_name,total,currency,status,created_at",workspaceId).order("created_at",{ascending:false}).limit(15),
    q("invoice_reminder_events","id,stage,status,failure_reason,sent_at,created_at",workspaceId).order("created_at",{ascending:false}).limit(15),
    q("quotations","id,number,client_name,total,currency_code,created_at",workspaceId).order("created_at",{ascending:false}).limit(10),
    q("expenses","id,vendor,amount,currency_code,created_at",workspaceId).order("created_at",{ascending:false}).limit(10),
  ]);
  soft(inv,rem,quo,exp);
  const ev=[
    ...(inv.data||[]).map(r=>({id:`i${r.id}`,at:r.created_at,kind:"invoice",title:`Invoice ${r.number} created for ${r.client_name}`,sub:`${money(r.total,r.currency)} · ${r.status}`})),
    ...(rem.data||[]).map(r=>({id:`r${r.id}`,at:r.sent_at||r.created_at,kind:"reminder",title:r.failure_reason?`Reminder (${r.stage}) failed`:`Reminder (${r.stage}) ${r.status}`,sub:r.failure_reason?String(r.failure_reason).slice(0,80):undefined})),
    ...(quo.data||[]).map(r=>({id:`q${r.id}`,at:r.created_at,kind:"quotation",title:`Quotation ${r.number} for ${r.client_name}`,sub:money(r.total,r.currency_code)})),
    ...(exp.data||[]).map(r=>({id:`e${r.id}`,at:r.created_at,kind:"expense",title:`Expense added: ${r.vendor||"vendor"}`,sub:money(r.amount,r.currency_code)})),
  ];
  return ev.filter(e=>e.at).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,40);
}

export async function loadSetup({workspaceId}) {
  if(!workspaceId)throw new Error("Main Workspace could not be verified.");
  const cnt=t=>supabase.from(t).select("id",{count:"exact",head:true}).eq("workspace_id",workspaceId);
  const [bp,c,s,i]=await Promise.all([q("business_profile","name,logo_url",workspaceId).limit(1).maybeSingle(),cnt("clients"),cnt("stock"),cnt("invoices")]);
  soft(bp,c,s,i);
  return [
    {key:"profile",label:"Add business details",done:Boolean(bp.data?.name),prompt:"Mera business profile complete karne mein madad karo"},
    {key:"logo",label:"Upload your logo",done:Boolean(bp.data?.logo_url),prompt:"Business logo kaise upload karun?"},
    {key:"client",label:"Add your first customer",done:(c.count||0)>0,prompt:"Ek naya customer add karna hai"},
    {key:"stock",label:"Add a stock item",done:(s.count||0)>0,prompt:"Ek naya stock item add karna hai"},
    {key:"invoice",label:"Create your first invoice",done:(i.count||0)>0,prompt:"Naya invoice banana hai"},
  ];
}
