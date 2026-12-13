import PublicWorkspaceAction from "@/components/workspace/PublicWorkspaceAction";
import {useRef,useState} from "react";
import {useParams} from "react-router-dom";
import {supabase} from "@/api/backendClient";

export default function PublicLeadForm() {
  const {token}=useParams(), id=useRef(crypto.randomUUID());
  const [busy,setBusy]=useState(false),[sent,setSent]=useState(false),[error,setError]=useState("");
  const submit=async e=>{
    e.preventDefault();const f=new FormData(e.currentTarget);
    setBusy(true);setError("");
    try {
      const {data,error:issue}=await supabase.functions.invoke("workspace-platform",{body:{action:"lead.capture",key:token,id:id.current,name:f.get("name"),email:f.get("email"),company:f.get("company")||null}});
      if(issue || data?.ok!==true) throw new Error("This form is unavailable. Try again later.");
      setSent(true);
    }catch(issue){setError(issue.message);}finally{setBusy(false);}
  };
  return <PublicWorkspaceAction title="Contact sales">
    {sent?<p role="status">Thanks. The sales team received your enquiry.</p>:<form className="space-y-3" onSubmit={submit}>
      <label className="block">Your name<input required name="name" maxLength={160} className="block w-full rounded border p-2"/></label>
      <label className="block">Email<input required name="email" type="email" maxLength={254} className="block w-full rounded border p-2"/></label>
      <label className="block">Company<input name="company" maxLength={160} className="block w-full rounded border p-2"/></label>
      {error && <p role="alert">{error}</p>}<button disabled={busy} className="rounded bg-violet-700 px-4 py-2 text-white">{busy?"Sending…":"Send enquiry"}</button>
    </form>}</PublicWorkspaceAction>;
}
