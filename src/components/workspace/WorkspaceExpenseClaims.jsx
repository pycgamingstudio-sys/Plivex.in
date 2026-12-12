import {useEffect,useRef,useState} from "react";
import {supabase} from "@/api/backendClient";
import {Button} from "@/components/ui/button";

export default function WorkspaceExpenseClaims({workspaceId,userId}) {
  const [claims,setClaims]=useState(null);
  const [issue,setIssue]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [revision,refresh]=useState(0);
  const keys=useRef(new Map());
  useEffect(()=>{
    if(!workspaceId)return;
    const controller=new AbortController();
    supabase.from("workspace_expense_claims").select("id,description,amount,currency_code,expense_date,status,created_by,decision_note")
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
    {issue&&<p role="alert">{issue}</p>}{notice&&<p role="status">{notice}</p>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={event=>submit(event,"submit")}>
      <label>Description<input name="description" required minLength={3} maxLength={500} className="block rounded-xl border p-2"/></label>
      <label>Expense date<input name="date" required type="date" className="block rounded-xl border p-2"/></label>
      <label>Amount<input name="amount" required type="number" min=".0001" step=".0001" className="block rounded-xl border p-2"/></label>
      <Button className="rounded-xl bg-[#123BB0]" disabled={busy}>Submit claim</Button>
    </form>
    {claims===null&&!issue?<p role="status">Loading claims…</p>:claims?.length===0?<p>No expense claims yet.</p>:claims?.map(claim=><article className="rounded-2xl border bg-white p-3" key={claim.id}>
      <h3>{claim.description}</h3><p>{claim.expense_date} · {claim.currency_code} {claim.amount} · {claim.status}</p>
      {claim.decision_note&&<p>{claim.decision_note}</p>}
      {claim.status==="submitted"&&claim.created_by!==userId&&<form className="flex flex-wrap items-end gap-2" onSubmit={event=>submit(event,"decide",claim.id)}>
        <label>Review note<input maxLength={500} name="note" className="block rounded-xl border p-2"/></label>
        <Button className="rounded-xl bg-[#123BB0]" value="approved" disabled={busy}>Approve</Button>
        <Button className="rounded-xl" variant="outline" value="rejected" disabled={busy}>Reject</Button>
      </form>}
    </article>)}
  </section>;
}
