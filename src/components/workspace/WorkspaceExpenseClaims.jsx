import {useEffect,useRef,useState} from "react";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

export default function WorkspaceExpenseClaims({workspaceId,userId,currencyCode="INR",canReview=false}) {
  const [claims,setClaims]=useState(null);
  const [issue,setIssue]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [revision,refresh]=useState(0);
  const keys=useRef(new Map());
  useEffect(()=>{
    if(!workspaceId)return;
    const controller=new AbortController();
    supabase.from("workspace_expense_claims").select("id,description,category,amount,currency_code,expense_date,status,created_by,decision_note,reimbursed_at,reimbursement_reference")
      .eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(100).abortSignal(controller.signal).then(({data,error})=>{
        if(controller.signal.aborted)return;
        if(error)setIssue("Expense claims could not load.");
        else setClaims(data||[]);
      });
    return ()=>controller.abort();
  },[workspaceId,revision]);
  async function submit(event,action,id) {
    event.preventDefault();
    const form=event.currentTarget;
    const values=Object.fromEntries(new FormData(form));
    if(action==="decide")values.status=event.nativeEvent.submitter?.value;
    const signature=JSON.stringify([workspaceId,values]);
    if(!id && !keys.current.has(signature))keys.current.set(signature,crypto.randomUUID());
    setBusy(true);setIssue("");setNotice("");
    try{
      const {data,error}=await supabase.rpc("main_workspace_expense_claim",{w:workspaceId,action,p_claim:id||keys.current.get(signature),values_in:values});
      if(error||!data?.ok)throw Error(error?.message||"Could not save claim.");
      keys.current.delete(signature);form.reset();setNotice("Claim "+data.status+".");refresh(n=>n+1);
    }catch(error){setIssue(error.message);}finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-2xl border bg-orange-50/60 p-4 shadow-sm">
    <h2 className="font-semibold">Expense claims</h2>
    {issue&&<p role="alert">{issue} <button type="button" className="underline" onClick={()=>refresh(n=>n+1)}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={event=>submit(event,"submit")}>
      <label>Description<input name="description" required minLength={3} maxLength={500} className="block rounded-xl border p-2"/></label>
      <label>Date<input name="date" required type="date" className="block rounded-xl border p-2"/></label>
      <label>Amount<input name="amount" required type="number" min=".0001" step=".0001" className="block rounded-xl border p-2"/></label>
      <label>Currency<select name="currency" defaultValue={currencyCode} className="block rounded-xl border bg-white p-2">{["INR","USD","GBP","AED","CAD","AUD","SGD","EUR"].map(code=><option key={code}>{code}</option>)}</select></label>
      <label>Category<select name="category" defaultValue="other" className="block rounded-xl border bg-white p-2">{["travel","meals","supplies","software","transport","utilities","other"].map(value=><option key={value} value={value}>{value[0].toUpperCase()+value.slice(1)}</option>)}</select></label>
      <Button className="rounded-xl bg-[#123BB0]" disabled={busy}>Submit claim</Button>
    </form>
    {claims===null&&!issue?<p role="status">Loading claims…</p>:claims?.length===0?<p>No expense claims yet. Submit the first claim using the form above.</p>:claims?.map(claim=><article className="rounded-2xl border bg-white p-3" key={claim.id}>
      <h3>{claim.description}</h3><p>{claim.category} · {claim.expense_date} · {claim.currency_code} {claim.amount} · {claim.status}</p>{claim.reimbursed_at&&<p className="text-xs text-slate-600">Reimbursed {new Date(claim.reimbursed_at).toLocaleString()}{claim.reimbursement_reference?" · Ref "+claim.reimbursement_reference:""}</p>}
      {claim.decision_note&&<p>{claim.decision_note}</p>}
      {canReview&&claim.status==="submitted"&&claim.created_by!==userId&&<form className="flex flex-wrap items-end gap-2" onSubmit={event=>submit(event,"decide",claim.id)}>
        <label>Review note<input maxLength={500} name="note" className="block rounded-xl border p-2"/></label>
        <Button className="rounded-xl bg-[#123BB0]" value="approved" disabled={busy}>Approve</Button>
        <Button className="rounded-xl" variant="outline" value="rejected" disabled={busy}>Reject</Button>
      </form>}
      {canReview&&claim.status==="approved"&&claim.created_by!==userId&&<form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event=>submit(event,"decide",claim.id)}><label>Reimbursement reference<input name="reimbursement_reference" maxLength={160} className="block rounded-xl border p-2" placeholder="Optional payment reference"/></label><Button className="rounded-xl bg-[#123BB0]" value="reimbursed" disabled={busy}>Mark reimbursed</Button></form>}
    </article>)}
  </section>;
}
