import { Link } from "react-router-dom";
import { useCallback,useEffect,useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { Copy,RefreshCw,Truck,UserPlus,ShieldCheck,Landmark } from "lucide-react";
const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const button="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const countries=["IN","US","GB","AE","CA","AU","SG"];
const newKey=()=>globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export default function WorkspaceSupplierPortal(){
 const {user}=useAuth();
 const canManage=["owner","admin","manager"].includes(user?.role);
 const canManagePayments=["owner","admin"].includes(user?.role);
 const [suppliers,setSuppliers]=useState([]),[name,setName]=useState(""),[email,setEmail]=useState("");
 const [inviteUrl,setInviteUrl]=useState(""),[provider,setProvider]=useState(""),[inviteExpiresAt,setInviteExpiresAt]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [globalPaymentsAvailable,setGlobalPaymentsAvailable]=useState(false),[globalSuppliers,setGlobalSuppliers]=useState([]);
 const [paymentForm,setPaymentForm]=useState({supplierId:"",providerCode:"bank_vault",destinationRef:"",maskedAccount:"",bankName:"",countryCode:user?.country_code||"IN",currencyCode:user?.currency_code||"INR"});
 const [decisionReason,setDecisionReason]=useState(""),[paymentError,setPaymentError]=useState(""),[paymentNotice,setPaymentNotice]=useState("");
 const [mfaChallenge,setMfaChallenge]=useState(null),[mfaCode,setMfaCode]=useState(""),[mfaBusy,setMfaBusy]=useState(false);
 const invoke=useCallback(async(body)=>{const {data,error}=await supabase.functions.invoke("workspace-supplier-portal",{body});if(error)throw error;if(data?.ok===false)throw new Error(data.error||"Supplier portal request failed.");return data;},[]);
 const load=useCallback(async()=>{const d=await invoke({action:"invite.list"});setSuppliers(d.suppliers||[]);},[invoke]);
 const loadGlobalPayments=useCallback(async()=>{
  if(!user?.workspace_id){setGlobalPaymentsAvailable(false);return;}
  try{const {data,error}=await supabase.rpc("global_list_supplier_payment_destination_status",{p_workspace_id:String(user.workspace_id).replace(/^WS-/i,"")});
   if(error||data?.ok!==true){setGlobalPaymentsAvailable(false);setGlobalSuppliers([]);return;}
   setGlobalPaymentsAvailable(true);setGlobalSuppliers(data.suppliers||[]);
   setPaymentForm(old=>({...old,supplierId:old.supplierId||data.suppliers?.[0]?.supplier_id||""}));
  }catch{setGlobalPaymentsAvailable(false);setGlobalSuppliers([]);}
 },[user?.workspace_id]);
 useEffect(()=>{if(canManage){load().catch(e=>setError(e.message));loadGlobalPayments();}},[load,loadGlobalPayments,canManage]);
 const run=async(fn,msg)=>{setBusy(true);setError("");setNotice("");try{await fn();setNotice(msg);try{await load();}catch{setError("The action succeeded, but supplier records could not refresh. Use Refresh to verify the latest state.");}}catch(e){setError(e.message||"Operation failed.");}finally{setBusy(false);}};
 const create=e=>{e.preventDefault();return run(async()=>{const d=await invoke({action:"invite.create",supplierName:name,email});setInviteUrl(d.inviteUrl);setProvider(d.emailProvider);setInviteExpiresAt(d.expiresAt);setName("");setEmail("");},"Supplier invitation created.");};
  const resend=s=>run(async()=>{const d=await invoke({action:"invite.resend",supplierId:s.id});setInviteUrl(d.inviteUrl);setProvider(d.emailProvider);setInviteExpiresAt(d.expiresAt);},"A new supplier invitation link was issued.");
  const copyInviteLink=async()=>{try{await navigator.clipboard.writeText(inviteUrl);setError("");setNotice("Invitation link copied.");}catch{setError("Could not copy the invitation link. Select and copy the link text manually.");}};
  const pendingReviews=suppliers.filter(s=>s.status==="submitted");
 const startMfaStepUp=async()=>{
  setMfaBusy(true);setPaymentError("");setPaymentNotice("");
  try{
   const {data:assurance,error:assuranceError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
   if(assuranceError)throw assuranceError;
   if(assurance?.currentLevel==="aal2"){setPaymentNotice("MFA step-up is already verified for this session.");return;}
   const {data:factors,error:factorsError}=await supabase.auth.mfa.listFactors();
   if(factorsError)throw factorsError;
   const factor=(factors?.totp||[]).find(item=>item.status==="verified");
   if(!factor)throw new Error("No verified authenticator is enrolled. Enable TOTP MFA in account security before changing supplier payout details.");
   const {data:challenge,error:challengeError}=await supabase.auth.mfa.challenge({factorId:factor.id});
   if(challengeError)throw challengeError;
   setMfaChallenge({factorId:factor.id,challengeId:challenge.id});
   setPaymentNotice("Enter the current code from your authenticator app to complete step-up verification.");
  }catch(e){setPaymentError(e.message||"Could not start MFA step-up.");}
  finally{setMfaBusy(false);}
 };
 const verifyMfaStepUp=async()=>{
  if(!mfaChallenge||!mfaCode.trim())return;
  setMfaBusy(true);setPaymentError("");setPaymentNotice("");
  try{
   const {error}=await supabase.auth.mfa.verify({factorId:mfaChallenge.factorId,challengeId:mfaChallenge.challengeId,code:mfaCode.trim()});
   if(error)throw error;
   const {data:assurance,error:assuranceError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
   if(assuranceError)throw assuranceError;
   if(assurance?.currentLevel!=="aal2")throw new Error("MFA verification did not elevate this session to AAL2.");
   setMfaChallenge(null);setMfaCode("");setPaymentNotice("MFA step-up verified. You can now submit or approve a payout destination change.");
  }catch(e){setPaymentError(e.message||"MFA verification failed.");}
  finally{setMfaBusy(false);}
 };
 const submitPaymentRequest=async(e)=>{
  e.preventDefault();setBusy(true);setPaymentError("");setPaymentNotice("");
  try{const {data,error}=await supabase.rpc("global_request_supplier_payment_destination",{
   p_workspace_id:user.workspace_id,p_supplier_id:paymentForm.supplierId,p_provider_code:paymentForm.providerCode,
   p_destination_ref:paymentForm.destinationRef,p_masked_account:paymentForm.maskedAccount,p_bank_name:paymentForm.bankName,
   p_country_code:paymentForm.countryCode,p_currency_code:paymentForm.currencyCode,p_idempotency_key:newKey()});
   if(error)throw error;if(data?.ok!==true)throw new Error(data?.reason||"Payout destination request failed.");
   setPaymentNotice(data.duplicate?"This request was already recorded.":"Payout destination change submitted for independent approval.");
   setPaymentForm(old=>({...old,destinationRef:"",maskedAccount:"",bankName:""}));await loadGlobalPayments();
  }catch(e){setPaymentError(e.message||"Request failed. Complete MFA step-up (AAL2) before submitting.");}
  finally{setBusy(false);}
 };
 const decidePaymentRequest=async(requestId,decision)=>{
  setBusy(true);setPaymentError("");setPaymentNotice("");
  try{const {data,error}=await supabase.rpc("global_decide_supplier_payment_destination",{
   p_workspace_id:user.workspace_id,p_request_id:requestId,p_decision:decision,p_reason:decisionReason});
   if(error)throw error;if(data?.ok!==true)throw new Error(data?.reason||"Approval decision failed.");
   setDecisionReason("");setPaymentNotice(decision==="approve"?"New payout destination approved; previous destination revoked.":"Payout destination change rejected.");
   await loadGlobalPayments();
  }catch(e){setPaymentError(e.message||"Approval failed. Independent approver and MFA step-up (AAL2) are required.");}
  finally{setBusy(false);}
 };
 if(!canManage)return null;
 return <section className="space-y-5 rounded-2xl border bg-white p-4 sm:p-5">
  <div className="flex items-center gap-2"><Truck className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Supplier onboarding portal</h2></div>
  <p className="mt-1 text-xs text-slate-500">Invite suppliers to submit tax identity, contact, address and payment terms. Links are single-use and expire after seven days. Brevo is tried first, then Resend, then a copyable link.</p>
  <form onSubmit={create} className="mt-4 grid gap-2 sm:grid-cols-2"><input className={input} required minLength={2} maxLength={200} placeholder="Supplier / company name" value={name} onChange={e=>setName(e.target.value)}/><input className={input} required type="email" placeholder="Supplier email" value={email} onChange={e=>setEmail(e.target.value)}/><button className={button+" sm:col-span-2"} disabled={busy}><UserPlus className="mr-1 inline h-3.5 w-3.5"/>Create invitation</button></form>
   {inviteUrl&&<div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-3"><p className="text-xs font-semibold">Invitation link · email provider: {provider}</p><p className="mt-1 text-xs text-slate-600">Expires: {inviteExpiresAt?new Date(inviteExpiresAt).toLocaleString():"Expiry unavailable"}</p><code className="mt-1 block break-all text-xs">{inviteUrl}</code><button type="button" className={outline+" mt-2"} onClick={copyInviteLink}><Copy className="mr-1 inline h-3.5 w-3.5"/>Copy link</button></div>}
   <div className="mt-4 flex items-center justify-between"><h3 className="text-sm font-semibold">Pending Supplier Reviews</h3><button className={outline} disabled={busy} onClick={()=>{load().catch(e=>setError(e.message));loadGlobalPayments();}}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button></div>
   <div className="space-y-2">{pendingReviews.map(s=><article key={s.id} className="rounded-lg border border-amber-200 bg-amber-50/40 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{s.supplier_name}</p><p className="text-xs text-slate-600">{s.contact_email} · Submitted {s.submitted_at?new Date(s.submitted_at).toLocaleString():"date unavailable"}</p>{s.tax_id&&<p className="mt-1 text-xs text-slate-600">Tax ID: {s.tax_id} · {s.tax_country_code}</p>}</div><div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>run(()=>invoke({action:"supplier.review",supplierId:s.id,status:"approved"}),"Supplier approved and added to the supplier directory.")}>Approve</button><button className={outline} disabled={busy} onClick={()=>run(()=>invoke({action:"supplier.review",supplierId:s.id,status:"rejected"}),"Supplier rejected.")}>Reject</button></div></div>{s.address&&Object.values(s.address).some(Boolean)&&<p className="mt-2 text-xs text-slate-600">{Object.values(s.address).filter(Boolean).join(", ")}</p>}</article>)}{!pendingReviews.length&&<p className="rounded-lg border border-dashed p-4 text-xs text-slate-500">No supplier profiles are waiting for review.</p>}</div>
   <div className="mt-5"><h3 className="text-sm font-semibold">Supplier invitations & records</h3><div className="mt-2 space-y-2">{suppliers.filter(s=>s.status!=="submitted").map(s=><article key={s.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{s.supplier_name}</p><p className="text-xs text-slate-500">{s.contact_email} · {s.status}</p>{s.invitation&&<p className="mt-1 text-xs text-slate-500">Invite: {s.invitation.state} · expires {new Date(s.invitation.expiresAt).toLocaleString()}</p>}{s.tax_id&&<p className="mt-1 text-xs text-slate-500">Tax ID: {s.tax_id} · {s.tax_country_code}</p>}</div><div className="flex flex-wrap gap-2">{s.status==="approved"&&<Link className={outline+" text-[#123BB0]"} to={"/platform/integrations/document-vault?supplier="+encodeURIComponent(s.id)}>Share documents</Link>}{["invited","rejected"].includes(s.status)&&<button className={outline} disabled={busy} onClick={()=>resend(s)}>{s.status==="rejected"?"Issue new invite":"Resend / issue new invite"}</button>}{s.status==="invited"&&<button className={outline} disabled={busy} onClick={()=>run(()=>invoke({action:"invite.revoke",supplierId:s.id}),"Supplier invite revoked.")}>Revoke invite</button>}</div></div>{s.address&&Object.values(s.address).some(Boolean)&&<p className="mt-2 text-xs text-slate-500">{Object.values(s.address).filter(Boolean).join(", ")}</p>}{s.payment_terms&&<p className="mt-1 text-xs text-slate-500">Payment terms: {s.payment_terms}</p>}{s.review_note&&<p className="mt-1 text-xs text-slate-500">Review note: {s.review_note}</p>}</article>)}{!suppliers.length&&<p className="text-xs text-slate-500">No supplier invitations yet.</p>}</div></div>
  {globalPaymentsAvailable&&<div className="border-t border-slate-200 pt-5">
   <div className="flex flex-wrap items-center gap-2"><Landmark className="h-5 w-5 text-violet-700"/><h3 className="font-semibold">Supplier payout destination controls</h3><span className="rounded-full bg-violet-50 px-2 py-1 text-[10px] font-bold text-violet-700">MFA + 2-person approval</span></div>
   <p className="mt-1 text-xs text-slate-500">Only masked account details and opaque vault/provider references are stored. Never enter raw bank account numbers. A change requires an AAL2 MFA session and approval by a different owner/admin.</p>
   <div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" className={outline} disabled={mfaBusy} onClick={startMfaStepUp}><ShieldCheck className="mr-1 inline h-3.5 w-3.5"/>Verify MFA step-up</button>
    {mfaChallenge&&<><input className={input+" max-w-48"} inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={mfaCode} onChange={e=>setMfaCode(e.target.value)} placeholder="Authenticator code"/><button type="button" className={button} disabled={mfaBusy||!mfaCode.trim()} onClick={verifyMfaStepUp}>Confirm code</button></>}
   </div>
   {canManagePayments&&<form onSubmit={submitPaymentRequest} className="mt-4 grid gap-2 sm:grid-cols-2">
    <select className={input} required value={paymentForm.supplierId} onChange={e=>setPaymentForm(o=>({...o,supplierId:e.target.value}))}><option value="">Select Global supplier</option>{globalSuppliers.map(s=><option key={s.supplier_id} value={s.supplier_id}>{s.supplier_name}</option>)}</select>
    <input className={input} required maxLength={32} value={paymentForm.providerCode} onChange={e=>setPaymentForm(o=>({...o,providerCode:e.target.value}))} placeholder="Provider code (e.g. bank_vault)"/>
    <input className={input} required minLength={14} maxLength={250} value={paymentForm.destinationRef} onChange={e=>setPaymentForm(o=>({...o,destinationRef:e.target.value}))} placeholder="Opaque reference: vault:... or provider:..."/>
    <input className={input} required pattern="[*xX]{2,}[0-9]{2,6}" value={paymentForm.maskedAccount} onChange={e=>setPaymentForm(o=>({...o,maskedAccount:e.target.value}))} placeholder="Masked account e.g. ****1234"/>
    <input className={input} required maxLength={120} value={paymentForm.bankName} onChange={e=>setPaymentForm(o=>({...o,bankName:e.target.value}))} placeholder="Bank / payout provider name"/>
    <div className="grid grid-cols-2 gap-2"><select className={input} value={paymentForm.countryCode} onChange={e=>setPaymentForm(o=>({...o,countryCode:e.target.value}))}>{countries.map(c=><option key={c} value={c}>{c}</option>)}</select><input className={input} required maxLength={3} minLength={3} value={paymentForm.currencyCode} onChange={e=>setPaymentForm(o=>({...o,currencyCode:e.target.value.toUpperCase()}))} placeholder="Currency"/></div>
    <button className={button+" sm:col-span-2"} disabled={busy||!paymentForm.supplierId}><ShieldCheck className="mr-1 inline h-3.5 w-3.5"/>Request payout destination change</button>
   </form>}
   <div className="mt-4 space-y-2">{globalSuppliers.map(s=><article key={s.supplier_id} className="rounded-xl border border-slate-200 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{s.supplier_name}</p>{s.active_destination?<p className="text-xs text-slate-500">Approved: {s.active_destination.bank_name} · {s.active_destination.masked_account} · {s.active_destination.currency_code}</p>:<p className="text-xs text-slate-500">No approved payout destination</p>}</div>{s.pending_request&&<span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">Change pending</span>}</div>
    {s.pending_request&&<div className="mt-2 rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-600">Requested destination: {s.pending_request.bank_name} · {s.pending_request.masked_account} · {s.pending_request.currency_code}</p><p className="mt-1 text-[10px] text-slate-500">Requested by a workspace administrator</p>
     {canManagePayments&&<div className="mt-2 space-y-2"><input className={input} minLength={10} maxLength={1000} value={decisionReason} onChange={e=>setDecisionReason(e.target.value)} placeholder="Approval / rejection reason (min. 10 characters)"/><div className="flex gap-2"><button type="button" className={button} disabled={busy||decisionReason.trim().length<10} onClick={()=>decidePaymentRequest(s.pending_request.request_id,"approve")}>Approve change</button><button type="button" className={outline} disabled={busy||decisionReason.trim().length<10} onClick={()=>decidePaymentRequest(s.pending_request.request_id,"reject")}>Reject change</button></div></div>}
    </div>}
   </article>)}{!globalSuppliers.length&&<p className="text-xs text-slate-500">No Global supplier records are available in this workspace.</p>}</div>
   {(paymentError||paymentNotice)&&<p role={paymentError?"alert":"status"} className={"mt-3 rounded-lg p-2 text-xs "+(paymentError?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{paymentError||paymentNotice}</p>}
  </div>}
  {(error||notice)&&<p role={error?"alert":"status"} className={"mt-3 rounded-lg p-2 text-xs "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </section>;
}
