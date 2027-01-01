// Only the caller's RLS-scoped client can read payroll runs. No employee
// identifier, individual pay, or bank details are returned to chat.
export function payrollQuestion(text) {
  const q=String(text??"").trim().toLowerCase().replace(/[?.!।]+$/,"");
  if(/^(?:payroll review|compare last two payroll runs|check payroll totals|payroll exceptions)$/.test(q))return "en";
  if(/^(?:payroll check karo|salary ka hisaab dikhao|payroll review dikhao|पेरोल रिपोर्ट दिखाओ|सैलरी का हिसाब बताओ)$/.test(q))return "hi";
  return null;
}
function cents(x){
  if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(String(x)))return null;
  return Math.round(Number(x)*100);
}
export function payrollTotals(rows,count) {
  if(!Array.isArray(rows)||!rows.length||count!==rows.length)return null;
  let net=0,gross=0,deductions=0,exceptions=0,published=0;
  for(const row of rows){
    const [g,d,n]=[row?.gross,row?.deductions,row?.net].map(cents);
    if(g===null||d===null||n===null)return null;
    if(g-d!==n)exceptions++;
    net+=n;gross+=g;deductions+=d;
    if(![net,gross,deductions].every(Number.isSafeInteger))return null;
    if(row.published_at)published++;
  }
  return {net,gross,deductions,exceptions,published,count};
}
export async function payrollReview(db,workspace,country,currency,lang) {
  const hi=lang==="hi";
  const unavailable=hi?"Payroll ka access ya complete data verify nahi hua.":"I could not verify access to complete payroll records.";
  if(!workspace||!country||!/^(INR|USD|GBP|CAD|AUD|AED|SGD)$/.test(currency))return unavailable;
  try{
    const {data:runs,error}=await db.from("workspace_hr_payroll_runs").select("id,period,status,country_code")
      .eq("workspace_id",workspace).is("deleted_at",null).order("period",{ascending:false}).limit(2);
    if(error||!runs?.length||runs.some(r=>!r.id||r.country_code!==country||!/^\d{4}-\d{2}-01$/.test(r.period)))return unavailable;
    const totals=await Promise.all(runs.map(async run=>{
      const {data,error,count}=await db.from("workspace_hr_payslips")
        .select("gross,deductions,net,published_at",{count:"exact"}).eq("workspace_id",workspace)
        .eq("run_id",run.id).eq("country_code",country).is("deleted_at",null).limit(1000);
      return error?null:payrollTotals(data,count);
    }));
    const money=n=>currency+" "+(n/100).toLocaleString(currency==="INR"?"en-IN":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2});
    const lines=[hi?"Payroll · aakhri do visible runs":"Payroll · latest visible runs"];
    for(const [i,r] of runs.entries()){
      const t=totals[i];
      lines.push(r.period.slice(0,7)+" · "+r.status);
      if(!t){lines.push(unavailable);continue;}
      lines.push("Gross "+money(t.gross)+" − "+money(t.deductions)+" · Net "+money(t.net),
        "Published "+t.published+"/"+t.count+" · "+(hi?"Hisaab mein farq ":"Arithmetic exceptions ")+t.exceptions);
    }
    const [current,previous]=totals;
    if(current&&previous&&!current.exceptions&&!previous.exceptions){
      lines.push((hi?"Net mein badlav ":"Net change ")+money(current.net-previous.net)+
        (hi?" · Payslips mein badlav ":" · Change in payslip count ")+(current.count-previous.count));
    }
    lines.push(hi?"Release se pehle attendance, adjustments aur approval milayein. Koi payment nahi kiya.":"Reconcile attendance, adjustments and approvals before release. No payment initiated.");
    return lines.join("\n");
  }catch{return unavailable;}
}
