import { invoiceDueLabel, readPartyReport } from "@/lib/partyReports.mjs";
import { useBrandedDialog } from "@/components/ui/branded-dialog";
import { useCallback,useEffect,useRef,useState } from "react";
import WorkspaceEntityReports from "./WorkspaceEntityReports";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { Landmark,Upload,BookOpen,ArrowLeftRight } from "lucide-react";
import { parseBankStatementImport } from "@/global/banking/statement-import.js";
import { matchesPdfStatementBalances } from "@/global/banking/pdf-statement-table.js";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const button="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
async function loadAccountingPeriods(workspaceId) {
 const {data,error}=await supabase.rpc("main_workspace_list_accounting_periods",{p_workspace_id:workspaceId});
 // Only older installations without the monthly RPC use named periods.
 if(error?.code==="PGRST202") {
  const legacy=await supabase.from("workspace_accounting_periods")
   .select("id,period_name,period_start,period_end,status,closed_at")
   .eq("workspace_id",workspaceId).order("period_start",{ascending:false}).limit(100);
  return legacy.error ? null : {mode:"named",rows:legacy.data};
 }
 if(error || data?.ok!==true || !Array.isArray(data.periods)) return null;
 return {mode:"monthly",rows:data.periods};
}

export default function WorkspaceBankAccounting(){
 const {user}=useAuth();const workspaceId=user?.workspace_id;const baseCurrency=user?.currency_code||"";
 const [data,setData]=useState({bank_accounts:[],imports:[],transactions:[],chart_accounts:[]});const [allocationInvoices,setAllocationInvoices]=useState([]);const [allocationBills,setAllocationBills]=useState([]);const [allocationDrafts,setAllocationDrafts]=useState({});const [adjustments,setAdjustments]=useState([]);const [adjustmentDrafts,setAdjustmentDrafts]=useState({});const [adjustmentOpenId,setAdjustmentOpenId]=useState(null);
 const [reports,setReports]=useState(null);
 const reportRequest=useRef(0);
 const reportKey=JSON.stringify([workspaceId,user?.id,user?.role]);
 const currentReports=reports?.key===reportKey?reports:null;
 const partyBalances=currentReports?.balances.data;
 const partyAging=currentReports?.aging.data;
 const refreshReports=useCallback(async(invoices)=>{
  const request=++reportRequest.current;
  setReports(null);
  const [balances,aging]=await Promise.all([
   readPartyReport(rpc,"main_workspace_party_balance_reconciliation",workspaceId),
   readPartyReport(rpc,"main_workspace_party_balance_aging",workspaceId)
  ]);
  if(request===reportRequest.current)setReports({key:reportKey,balances,aging,invoices});
 },[reportKey,workspaceId]);
 const [journals,setJournals]=useState([]);const [rates,setRates]=useState([]);const [fx,setFx]=useState([]);const [periods,setPeriods]=useState([]);const [periodForm,setPeriodForm]=useState({name:"",start:"",end:""});
 const {confirm}=useBrandedDialog();
 const [periodMode,setPeriodMode]=useState("loading");
 const [month,setMonth]=useState("");
 const [accountForm,setAccountForm]=useState({bank:"",name:"",last4:"",currency:baseCurrency,chart:"",opening:"0"});
 const [statement,setStatement]=useState({account:"",start:"",end:"",opening:"0",closing:"0"});const [file,setFile]=useState(null);const [importRequestKey,setImportRequestKey]=useState(null);
 const [journal,setJournal]=useState({date:new Date().toISOString().slice(0,10),description:"Manual journal entry",debitAccount:"",creditAccount:"",amount:"",currency:baseCurrency});
 const [fxForm,setFxForm]=useState({from:"",to:baseCurrency,rate:"",date:new Date().toISOString().slice(0,10),source:"manual"});
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const [dateFormat,setDateFormat]=useState("iso");
 const isPdf=/\.pdf$/i.test(file?.name||"");
 const [previewSnapshot,setPreview]=useState(null);
 const preview=previewSnapshot?.file===file&&previewSnapshot?.dateFormat===dateFormat?previewSnapshot.result:null;
 const rpc=async(name,args)=>{const {data,error}=await supabase.rpc(name,args);if(error)throw error;if(data?.ok===false)throw new Error(({
  period_not_completed:"Choose a month that has already ended.",
  unposted_journals_exist:"Post or resolve draft journals before closing this month.",
  posted_journal_unbalanced:"Review unbalanced journals before closing this month.",
  period_journal_totals_unbalanced:"Review the monthly debit and credit totals before closing."
 })[data.reason]||data.reason||"Accounting request failed.");return data;};
 const load=useCallback(async()=>{
  if(!workspaceId)return;
  const [b,j,r,f,p,a,v,adj]=await Promise.all([
   rpc("main_workspace_list_bank_data",{p_workspace_id:workspaceId}),
   rpc("main_workspace_list_journal_entries",{p_workspace_id:workspaceId}),
   rpc("main_workspace_list_fx_rates",{p_workspace_id:workspaceId}),
   rpc("main_workspace_fx_reconciliation",{p_workspace_id:workspaceId}),
   loadAccountingPeriods(workspaceId),
   rpc("main_workspace_list_bank_payment_invoices",{p_workspace_id:workspaceId}),
   ["admin","accountant"].includes(user?.role)?rpc("main_workspace_list_bank_allocation_bills",{p_workspace_id:workspaceId}):Promise.resolve({bills:[]}),
    supabase.from("bank_reconciliation_adjustments").select("id,import_id,adjustment_minor,currency_code,reason,created_at,created_by").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(100)
  ]);
  if(adj.error)throw adj.error;
  if(!Array.isArray(j?.entries)) throw new Error("Could not load journal entries. Please reload the page.");
  setData({bank_accounts:b.bank_accounts||[],imports:b.imports||[],transactions:b.transactions||[],chart_accounts:b.chart_accounts||[]});setAdjustments(adj.data||[]);setAllocationInvoices(a.invoices||[]);setAllocationBills(v.bills||[]);setJournals(j.entries||[]);setRates(r.rates||[]);setFx(f.accounts||[]);setPeriods(p?.rows||[]);setPeriodMode(p?.mode||"unavailable");
  await refreshReports(a.invoices);
 },[workspaceId,user?.role,refreshReports]);
 useEffect(()=>{if(["admin","manager","accountant"].includes(user?.role))load().catch(e=>setError(e.message));},[load,user?.role]);
 const run=async(fn,msg)=>{setBusy(true);setError("");setNotice("");try{await fn();await load();setNotice(msg);return true;}catch(e){setError(e.message||"Operation failed.");return false;}finally{setBusy(false);}};
 const createAccount=e=>{e.preventDefault();return run(()=>rpc("main_workspace_create_bank_account",{p_workspace_id:workspaceId,p_bank_name:accountForm.bank,p_account_name:accountForm.name,p_last4:accountForm.last4,p_currency_code:accountForm.currency,p_chart_account_id:accountForm.chart,p_opening_balance:Number(accountForm.opening)}),"Bank account saved.");};
 const statementInput=useRef(null);
 useEffect(()=>{
  if(!file){
   if(statementInput.current)statementInput.current.value="";
   return undefined;
  }
  const controller=new AbortController();
  const parse=async()=>{
   if(isPdf){
    const {parseBankPdfStatement}=await import("@/global/banking/pdf-statement-import.js");
    return parseBankPdfStatement(file,{dateFormat,signal:controller.signal});
   }
   return parseBankStatementImport(await file.text(),{dateFormat});
  };
  parse().then(result=>{
   if(!controller.signal.aborted)setPreview({file,dateFormat,result});
  }).catch(err=>{
   if(!controller.signal.aborted)setError(err.message||"Could not read the statement.");
  });
  return ()=>controller.abort();
 },[dateFormat,file,isPdf]);
 const selectStatementFile=e=>{
  setNotice("");
  const selected=e.target.files?.[0]||null;
  setPreview(null);
  setError("");
  if(selected?.size>5*1024*1024){
   e.target.value="";
   setFile(null);setImportRequestKey(null);setError("Statement file must be 5 MB or smaller.");return;
  }
  if(/\.pdf$/i.test(selected?.name||""))setStatement(v=>({...v,opening:"",closing:""}));
  setFile(selected);setImportRequestKey(selected?crypto.randomUUID():null);
 };
 const importStatement=async e=>{e.preventDefault();if(!file||!importRequestKey){setError("Choose a bank statement and preview it before importing.");return;}if(!preview){setError("Preview the statement before importing.");return;}if(statement.start&&statement.end&&statement.start>statement.end){setError("Statement start date must be on or before the end date.");return;}const opening=Number(statement.opening),closing=Number(statement.closing);if(!Number.isFinite(opening)||!Number.isFinite(closing)){setError("Opening and closing balances must be valid numbers.");return;}if(!preview.rows.length){setError("The statement contains no valid transaction rows to import.");return;}if(isPdf&&(preview.errors.length>0||!matchesPdfStatementBalances({rows:preview.rows,opening:statement.opening,closing:statement.closing}))){
  setError("Every PDF row must be valid and the signed total must match the opening and closing balances. Check the date format or use the bank CSV.");
  return;
 }const completed=await run(async()=>{const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());const fileHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_").replace(/\.{2,}/g,"_").replace(/\.(?:csv|pdf)$/i,"").slice(0,116)+(isPdf?".pdf":".csv");const storagePath=`${workspaceId}/${importRequestKey}/${safeName}`;const upload=await supabase.storage.from("bank-statements").upload(storagePath,file,{upsert:true,contentType:isPdf?"application/pdf":"text/csv"});if(upload.error)throw upload.error;const result=await rpc("main_workspace_import_bank_statement_with_report",{p_workspace_id:workspaceId,p_bank_account_id:statement.account,p_rows:preview.rows,p_opening_balance:opening,p_closing_balance:closing,p_start:statement.start||null,p_end:statement.end||null,p_idempotency_key:importRequestKey,p_source_file_name:file.name.slice(0,180),p_parser_version:(isPdf?"plivex-pdf-v1-":"plivex-csv-v2-")+dateFormat,p_source_file_sha256:fileHash,p_source_storage_path:storagePath,p_rejected_rows:preview.errors});await rpc("main_workspace_suggest_bank_matches",{p_workspace_id:workspaceId,p_import_id:result.import_id});await rpc("main_workspace_reconcile_bank_import",{p_workspace_id:workspaceId,p_import_id:result.import_id});},"Statement imported; suggestions and reconciliation status updated.");if(completed){setFile(null);setPreview(null);setImportRequestKey(null);}};
 const confirmMatch=id=>run(()=>rpc("main_workspace_confirm_bank_match",{p_workspace_id:workspaceId,p_transaction_id:id}),"Bank match confirmed. This does not automatically mark an invoice paid; payment allocations are separate.");
 const rejectMatch=id=>run(()=>rpc("main_workspace_reject_bank_match",{p_workspace_id:workspaceId,p_transaction_id:id}),"Suggestion rejected and returned to the unmatched queue.");
 const reconcile=id=>run(()=>rpc("main_workspace_reconcile_bank_import",{p_workspace_id:workspaceId,p_import_id:id}),"Reconciliation recalculated. Unmatched or suggested transactions keep the statement in review.");
 const openAdjustment=id=>{setAdjustmentOpenId(id);setAdjustmentDrafts(prev=>({...prev,[id]:prev[id]||{amount:"",reason:"",key:crypto.randomUUID()}}));};
 const updateAdjustmentDraft=(id,patch)=>setAdjustmentDrafts(prev=>({...prev,[id]:{...(prev[id]||{amount:"",reason:"",key:crypto.randomUUID()}),...patch}}));
 const recordAdjustment=(e,id)=>{e.preventDefault();const draft=adjustmentDrafts[id];const amountMinor=Math.round(Number(draft?.amount)*100);if(!Number.isSafeInteger(amountMinor)||amountMinor===0){setError("Enter a non-zero signed adjustment amount.");return;}if(!draft?.reason?.trim()||draft.reason.trim().length<5){setError("Enter a clear reason of at least five characters.");return;}return run(async()=>{await rpc("main_workspace_record_bank_reconciliation_adjustment",{p_workspace_id:workspaceId,p_import_id:id,p_adjustment_minor:amountMinor,p_reason:draft.reason.trim(),p_idempotency_key:draft.key});setAdjustmentOpenId(null);setAdjustmentDrafts(prev=>({...prev,[id]:{amount:"",reason:"",key:crypto.randomUUID()}}));},"Authorized reconciliation-only adjustment recorded. Reconcile again; no journal entry was posted.");};
 const updateAllocationDraft=(transactionId,patch)=>setAllocationDrafts(prev=>{const current=prev[transactionId]||{invoiceId:"",amount:"",key:crypto.randomUUID()};return {...prev,[transactionId]:{...current,...patch,key:patch.invoiceId!==undefined||patch.billId!==undefined||patch.amount!==undefined?crypto.randomUUID():current.key}};});
 const allocateBankPayment=transactionId=>{const draft=allocationDrafts[transactionId];if(!draft?.invoiceId||!draft.amount||!Number.isFinite(Number(draft.amount))||Number(draft.amount)<=0){setError("Select an invoice and enter a positive allocation amount.");return;}const amountMinor=Math.round(Number(draft.amount)*100);if(!Number.isSafeInteger(amountMinor)||amountMinor<=0){setError("Allocation amount is invalid.");return;}return run(async()=>{await rpc("main_workspace_allocate_bank_credit_to_main_invoice",{p_workspace_id:workspaceId,p_transaction_id:transactionId,p_invoice_id:draft.invoiceId,p_amount_minor:amountMinor,p_idempotency_key:draft.key,p_notes:"Allocated from imported bank statement."});setAllocationDrafts(prev=>({...prev,[transactionId]:{invoiceId:"",amount:"",key:crypto.randomUUID()}}));},"Bank credit allocated to invoice; payment ledger updated.");};
 const allocateSupplierPayment=transactionId=>{const draft=allocationDrafts["vendor:"+transactionId];if(!draft?.billId||!draft.amount||!Number.isFinite(Number(draft.amount))||Number(draft.amount)<=0){setError("Select a supplier bill and enter a positive allocation amount.");return;}const amountMinor=Math.round(Number(draft.amount)*100);if(!Number.isSafeInteger(amountMinor)||amountMinor<=0){setError("Allocation amount is invalid.");return;}return run(async()=>{await rpc("main_workspace_allocate_bank_debit_to_supplier_bill",{p_workspace_id:workspaceId,p_transaction_id:transactionId,p_purchase_bill_id:draft.billId,p_amount_minor:amountMinor,p_idempotency_key:draft.key,p_notes:"Allocated from imported bank statement."});setAllocationDrafts(prev=>({...prev,["vendor:"+transactionId]:{billId:"",amount:"",key:crypto.randomUUID()}}));},"Bank debit allocated to supplier bill; payable ledger updated.");};
 const createJournal=e=>{e.preventDefault();const amount=Number(journal.amount);return run(()=>rpc("main_workspace_create_journal_entry",{p_workspace_id:workspaceId,p_entry_date:journal.date,p_description:journal.description,p_currency_code:journal.currency,p_idempotency_key:crypto.randomUUID(),p_lines:[{account_id:journal.debitAccount,debit:amount,credit:0,memo:"Debit"},{account_id:journal.creditAccount,debit:0,credit:amount,memo:"Credit"}]}),"Balanced journal draft created. Post it after review.");};
 const postJournal=id=>run(()=>rpc("main_workspace_post_journal_entry",{p_workspace_id:workspaceId,p_entry_id:id}),"Journal entry posted.");
 const saveFx=e=>{e.preventDefault();return run(()=>rpc("main_workspace_save_fx_rate",{p_workspace_id:workspaceId,p_from_currency:fxForm.from,p_to_currency:fxForm.to,p_rate:Number(fxForm.rate),p_effective_date:fxForm.date,p_source:fxForm.source}),"FX rate snapshot saved.");};
 const closeMonth=async event=>{
  event.preventDefault();
  if(busy || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
  const start=month+"-01";
  const end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
  if(!await confirm("Close "+start+" through "+end+"? Confirm all statements are reconciled and approvals are complete. Closing locks journal changes.",{title:"Review accounting month",confirmLabel:"Close month"})) return;
  await run(async()=>{
   const result=await rpc("main_workspace_close_accounting_period",{p_workspace_id:workspaceId,p_period_start:start,p_period_end:end,p_notes:"Reviewed and closed from Main Workspace accounting."});
   if(result?.ok!==true || result.status!=="closed") throw new Error("The server did not confirm the accounting close.");
   setMonth("");
  },"Accounting month closed.");
 };
 const createPeriod=e=>{e.preventDefault();return run(async()=>{const result=await rpc("main_workspace_create_accounting_period",{p_workspace_id:workspaceId,p_period_name:periodForm.name,p_period_start:periodForm.start,p_period_end:periodForm.end});if(result?.ok===false)throw new Error(result.reason||"Could not create accounting period.");setPeriodForm({name:"",start:"",end:""});},"Accounting period created.");};
 const closePeriod=id=>run(async()=>{const result=await rpc("main_workspace_close_accounting_period",{p_workspace_id:workspaceId,p_period_id:id,p_close_note:"Reviewed and closed from Main Workspace accounting."});if(result?.ok===false)throw new Error(result.reason==="period_has_open_items"?("Close blocked: "+(result.unreconciled_statements||0)+" unreconciled statements, "+(result.draft_journals||0)+" draft journals, "+(result.pending_approvals||0)+" pending approvals."):result.reason||"Could not close period.");},"Accounting period closed and audit record saved.");
 if(!["admin","manager","accountant"].includes(user?.role))return null;
 return <div className="space-y-5">
  <section className="rounded-2xl border bg-white p-4 sm:p-5">
   <div className="flex items-center gap-2"><Landmark className="h-5 w-5 text-blue-700"/><h2 className="font-semibold">Bank statement import & reconciliation</h2></div>
   <p className="mt-1 text-xs text-slate-500">Upload a CSV or a text PDF with Date, Description, Debit and Credit columns. For PDFs, enter both balances from the source statement and check the preview before importing. Select the date format shown on the statement and check the normalized dates in the preview. Review exact-match suggestions for invoices, expenses, refunds and supplier bills; confirm or reject each suggestion. Reconciliation stays in review until every row is matched or excluded. Admins and managers can record audited reconciliation-only adjustments; these do not post journal entries.</p>
   <nav aria-label="Banking sections" className="my-4 flex flex-wrap gap-2 border-b pb-3 text-xs font-semibold">
    <a href="#bank-import" className="rounded-lg px-3 py-2 text-blue-800 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">Import</a>
    <a href="#bank-match" className="rounded-lg px-3 py-2 text-blue-800 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">Match</a>
    <a href="#bank-reconcile" className="rounded-lg px-3 py-2 text-blue-800 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">Reconcile</a>
    <a href="#bank-adjustments" className="rounded-lg px-3 py-2 text-blue-800 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">Adjustments</a>
   </nav>
   <form id="bank-import" onSubmit={createAccount} className="mt-4 grid gap-2 sm:grid-cols-3"><input className={field} required placeholder="Bank name" value={accountForm.bank} onChange={e=>setAccountForm(v=>({...v,bank:e.target.value}))}/><input className={field} required placeholder="Account name" value={accountForm.name} onChange={e=>setAccountForm(v=>({...v,name:e.target.value}))}/><input className={field} required maxLength={4} minLength={4} placeholder="Last 4 digits" value={accountForm.last4} onChange={e=>setAccountForm(v=>({...v,last4:e.target.value}))}/><select className={field} value={accountForm.currency} onChange={e=>setAccountForm(v=>({...v,currency:e.target.value}))}><option value={baseCurrency}>{baseCurrency}</option>{["USD","GBP","EUR","AED","CAD","AUD","SGD","INR"].filter(x=>x!==baseCurrency).map(x=><option key={x}>{x}</option>)}</select><select className={field} required value={accountForm.chart} onChange={e=>setAccountForm(v=>({...v,chart:e.target.value}))}><option value="">Link chart-of-accounts asset</option>{data.chart_accounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select><input className={field} type="number" step="0.01" placeholder="Opening balance" value={accountForm.opening} onChange={e=>setAccountForm(v=>({...v,opening:e.target.value}))}/><button className={button+" sm:col-span-3"} disabled={busy}>Add bank account</button></form>
   <form onSubmit={importStatement} className="mt-4 grid min-w-0 grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-3">
    <label className="min-w-0 text-xs font-medium text-slate-700 sm:col-span-3">Statement account<select className={field+" mt-1 min-w-0"} required value={statement.account} onChange={e=>setStatement(v=>({...v,account:e.target.value}))}><option value="">Select bank account for statement import</option>{data.bank_accounts.map(a=><option key={a.id} value={a.id}>{a.bank_name} · {a.account_name} · {a.account_last4} · {a.currency_code}</option>)}</select></label>
    <label className="min-w-0 text-xs font-medium text-slate-700">Statement start date<input className={field+" mt-1 min-w-0"} type="date" value={statement.start} onChange={e=>setStatement(v=>({...v,start:e.target.value}))}/></label>
    <label className="min-w-0 text-xs font-medium text-slate-700">Statement end date<input className={field+" mt-1 min-w-0"} type="date" value={statement.end} onChange={e=>setStatement(v=>({...v,end:e.target.value}))}/></label>
    <label className="min-w-0 text-xs font-medium text-slate-700">Bank statement<input className={field+" mt-1"} ref={statementInput} type="file" accept=".csv,.pdf,text/csv,application/pdf" disabled={busy} onChange={selectStatementFile}/></label>
    <label className="min-w-0 text-xs font-medium text-slate-700">Statement date format<select className={field+" mt-1"} value={dateFormat} disabled={busy} onChange={e=>{setDateFormat(e.target.value);setPreview(null);setError("");}}><option value="iso">YYYY-MM-DD</option><option value="dmy">DD/MM/YYYY</option><option value="mdy">MM/DD/YYYY</option></select></label>
    <label className="min-w-0 text-xs font-medium text-slate-700">Opening balance<input className={field+" mt-1 min-w-0"} type="number" step="0.01" placeholder="Opening balance" value={statement.opening} onChange={e=>setStatement(v=>({...v,opening:e.target.value}))}/></label>
    <label className="min-w-0 text-xs font-medium text-slate-700">Closing balance<input className={field+" mt-1 min-w-0"} type="number" step="0.01" placeholder="Closing balance" value={statement.closing} onChange={e=>setStatement(v=>({...v,closing:e.target.value}))}/></label>
    <button className={button+" sm:col-span-3"} disabled={busy||!statement.account||!preview?.rows.length}><Upload className="mr-1 inline h-3.5 w-3.5"/>Import & suggest matches</button>
   </form>
   {preview&&<section className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs" aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{isPdf?"PDF":"CSV"} preview</strong><span>{preview.totalRows} rows · {preview.summary?.accepted ?? preview.rows.length} accepted · {preview.summary?.duplicate ?? 0} duplicate · {preview.summary?.rejected ?? preview.errors.length} rejected · {preview.summary?.reviewRequired ?? 0} review required</span></div>
    {preview.errors.length>0&&<div className="mt-2 space-y-1 text-rose-700"><p className="font-semibold">{isPdf?"Correct the PDF preview or use the bank CSV before importing:":"Rejected rows will be saved with the import report:"}</p>{preview.errors.slice(0,10).map(issue=><p key={issue.sourceRow}>Row {issue.sourceRow}: {issue.reason}</p>)}{preview.errors.length>10&&<p>And {preview.errors.length-10} more invalid rows.</p>}</div>}
    {preview.rows.length>0&&<div className="mt-2 overflow-x-auto"><table className="w-full text-left"><thead><tr><th className="pr-3">Row</th><th className="pr-3">Date</th><th className="pr-3">Description</th><th className="pr-3">Direction</th><th>Amount</th></tr></thead><tbody>{preview.rows.slice(0,8).map(row=><tr key={row.sourceRow}><td className="pr-3">{row.sourceRow}</td><td className="pr-3">{row.date}</td><td className="pr-3">{row.description}</td><td className="pr-3">{row.direction}</td><td>{row.amount}</td></tr>)}</tbody></table></div>}
   </section>}
   <div id="bank-reconcile" className="mt-4 scroll-mt-24 space-y-2"><span id="bank-adjustments" className="block scroll-mt-24" /><h3 className="text-sm font-semibold">Imported statements</h3>{data.imports.map(i=><div key={i.id} className="border-t py-2 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><span>{i.statement_start||"—"} to {i.statement_end||"—"} · {i.currency_code} · {i.status} · Difference {i.reconciliation_difference??"not checked"}</span><div className="flex gap-2"><button className={outline} disabled={busy} onClick={()=>reconcile(i.id)}>Reconcile</button>{["admin","manager"].includes(user?.role)&&<button className={outline} disabled={busy} onClick={()=>openAdjustment(i.id)}>Add adjustment</button>}</div></div>{adjustments.filter(a=>a.import_id===i.id).map(a=><p key={a.id} className="mt-1 text-slate-500">Adjustment {(a.adjustment_minor/100).toFixed(2)} {a.currency_code} · {a.reason} · {new Date(a.created_at).toLocaleString()}</p>)}{adjustmentOpenId===i.id&&["admin","manager"].includes(user?.role)&&<form onSubmit={e=>recordAdjustment(e,i.id)} className="mt-2 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[150px_minmax(0,1fr)_auto_auto]"><input className={field} type="number" step="0.01" required placeholder={"Signed amount "+i.currency_code} value={adjustmentDrafts[i.id]?.amount||""} onChange={e=>updateAdjustmentDraft(i.id,{amount:e.target.value})}/><input className={field} type="text" required minLength={5} maxLength={500} placeholder="Reason for reconciliation adjustment" value={adjustmentDrafts[i.id]?.reason||""} onChange={e=>updateAdjustmentDraft(i.id,{reason:e.target.value})}/><button className={button} disabled={busy}>Record adjustment</button><button type="button" className={outline} disabled={busy} onClick={()=>setAdjustmentOpenId(null)}>Cancel</button><p className="text-[11px] text-slate-500 sm:col-span-4">Reconciliation-only adjustment. Use + to increase the expected closing balance and - to decrease it. This changes the reconciliation calculation and audit trail; it does not post a journal entry.</p></form>}</div>)}</div>
   <div id="bank-match" className="mt-4 scroll-mt-24 space-y-2"><h3 className="text-sm font-semibold">Transactions & match suggestions</h3>{data.transactions.map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-xs"><span>{t.transaction_date} · {t.description} · {t.direction} {t.currency_code} {t.amount} · {t.category} · {t.status}{t.matched_invoice_id?(t.status==="suggested"?" · invoice suggested":" · invoice"):""}{t.matched_expense_id?(t.status==="suggested"?" · expense suggested":" · expense"):""}{t.matched_refund_id?(t.status==="suggested"?" · refund suggested":" · refund"):""}{t.matched_purchase_bill_id?(t.status==="suggested"?" · supplier bill suggested":" · supplier bill"):""}</span>{t.status==="suggested"&&<><button className={outline} disabled={busy} onClick={()=>confirmMatch(t.id)}>Confirm match</button><button className={outline} disabled={busy} onClick={()=>rejectMatch(t.id)}>Reject suggestion</button></>}{t.direction==="credit"&&t.status!=="excluded"&&<div className="grid w-full gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-[minmax(0,1fr)_140px_auto]"><select className={field} aria-label="Invoice to allocate bank credit" value={allocationDrafts[t.id]?.invoiceId||""} onChange={e=>updateAllocationDraft(t.id,{invoiceId:e.target.value})}><option value="">Allocate to customer invoice…</option>{allocationInvoices.filter(i=>i.currency_code===t.currency_code).map(i=><option key={i.id} value={i.id}>{i.invoice_number} · {i.client_name} · outstanding {((i.outstanding_minor||0)/100).toFixed(2)} {i.currency_code}</option>)}</select><input className={field} aria-label="Allocation amount" type="number" min="0.01" step="0.01" placeholder={"Amount "+t.currency_code} value={allocationDrafts[t.id]?.amount||""} onChange={e=>updateAllocationDraft(t.id,{amount:e.target.value})}/><button className={button} disabled={busy||!allocationDrafts[t.id]?.invoiceId||!allocationDrafts[t.id]?.amount} onClick={()=>allocateBankPayment(t.id)}>Allocate payment</button></div>}{t.direction==="debit"&&t.status!=="excluded"&&["admin","accountant"].includes(user?.role)&&<div className="grid w-full gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-[minmax(0,1fr)_140px_auto]"><select className={field} aria-label="Supplier bill to allocate bank debit" value={allocationDrafts["vendor:"+t.id]?.billId||""} onChange={e=>updateAllocationDraft("vendor:"+t.id,{billId:e.target.value})}><option value="">Allocate to supplier bill…</option>{allocationBills.filter(b=>b.currency_code===t.currency_code).map(b=><option key={b.id} value={b.id}>{b.supplier_name} · outstanding {((b.outstanding_minor||0)/100).toFixed(2)} {b.currency_code}</option>)}</select><input className={field} aria-label="Supplier payment allocation amount" type="number" min="0.01" step="0.01" placeholder={"Amount "+t.currency_code} value={allocationDrafts["vendor:"+t.id]?.amount||""} onChange={e=>updateAllocationDraft("vendor:"+t.id,{amount:e.target.value})}/><button className={button} disabled={busy||!allocationDrafts["vendor:"+t.id]?.billId||!allocationDrafts["vendor:"+t.id]?.amount} onClick={()=>allocateSupplierPayment(t.id)}>Allocate supplier payment</button></div>}</div>)}</div>
  </section>
  <section className="rounded-2xl border bg-white p-4 sm:p-5">
   <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Customer & supplier balance reconciliation</h2></div>
   {currentReports && (
    <div className="mt-3 space-y-3">
     <h3 className="font-semibold text-sm">Open customer invoices</h3>
     <p className="text-xs text-slate-600">Amounts due include recorded payments and reversals.{currentReports.balances.unlinked&&currentReports.aging.unlinked&&" No linked ledger is available for supplier ageing or reconciliation."}</p>
     {!Array.isArray(currentReports.invoices)?<p role="alert">Invoice balances could not be loaded.</p>:currentReports.invoices.length===0?<p className="text-sm">No open customer invoices.</p>:
      <ul className="divide-y text-sm">{currentReports.invoices.map(invoice=>(
       <li className="grid gap-1 py-3 sm:grid-cols-3" key={invoice.id}>
        <span className="break-words">{invoice.client_name || "Customer"} · {invoice.invoice_number}</span>
        <span>{invoiceDueLabel(invoice.due_date,new Date().toLocaleDateString("sv-SE"))}</span>
        <strong className="tabular-nums">{Number.isSafeInteger(invoice.outstanding_minor) && /^[A-Z]{3}$/.test(invoice.currency_code) ? invoice.currency_code+" "+(invoice.outstanding_minor/100).toFixed(2) : "Amount unavailable"}</strong>
       </li>
      ))}</ul>}
    </div>
   )}
   {(partyBalances||partyAging)&&<div className="mt-5 border-t pt-4">
    <h3 className="text-sm font-semibold">Linked ledger</h3>
    <p className="mt-1 text-xs text-slate-600">These figures cover linked ledger records only. They may include invoices listed above. Do not add the two reports together.</p>
   </div>}
   {partyBalances?.accounts_receivable?.length>0&&<div className="mt-3"><h3 className="text-xs font-semibold">Accounts receivable</h3><div className="mt-2 space-y-2">{partyBalances.accounts_receivable.map((item,i)=><div key={`${item.currency_code}:${item.party_id ?? `${item.party_name}:${i}`}`} className="grid gap-1 border-t py-2 text-xs sm:grid-cols-5"><strong>{item.party_name}</strong><span>{item.currency_code} · Invoiced {((item.invoiced_minor||0)/100).toFixed(2)}</span><span>Paid {((item.cached_paid_minor||0)/100).toFixed(2)}</span><span>Ledger difference {((item.ledger_difference_minor||0)/100).toFixed(2)}</span><span>Refunds {((item.refunded_minor||0)/100).toFixed(2)}</span></div>)}</div></div>}
   {partyBalances?.accounts_payable?.length>0&&<div className="mt-3"><h3 className="text-xs font-semibold">Accounts payable</h3><div className="mt-2 space-y-2">{partyBalances.accounts_payable.map((item,i)=><div key={`${item.currency_code}:${item.party_id ?? `${item.party_name}:${i}`}`} className="grid gap-1 border-t py-2 text-xs sm:grid-cols-5"><strong>{item.party_name}</strong><span>{item.currency_code} · Billed {((item.billed_minor||0)/100).toFixed(2)}</span><span>Paid {((item.cached_paid_minor||0)/100).toFixed(2)}</span><span>Supplier credits {((item.supplier_credit_minor||0)/100).toFixed(2)}{item.credit_surplus_minor>0&&<span className="block font-medium">Unused credit {item.currency_code} {(item.credit_surplus_minor/100).toFixed(2)}</span>}</span><span>Net payable {((item.net_payable_after_credits_minor||0)/100).toFixed(2)} · Ledger diff {((item.ledger_difference_minor||0)/100).toFixed(2)}</span></div>)}</div></div>}
   {!currentReports&&!error&&<p role="status" className="mt-3 text-sm">Loading balances…</p>}
   {currentReports&&<div role="status" className="mt-3 space-y-2 text-sm">
    {currentReports.balances.unlinked&&!currentReports.aging.unlinked&&<p>Ledger reconciliation is unavailable for this workspace.</p>}
    {currentReports.aging.unlinked&&!currentReports.balances.unlinked&&<p>Ageing is unavailable for this workspace.</p>}
    {currentReports.balances.message&&<p>Balance reconciliation · {currentReports.balances.message}</p>}
    {currentReports.aging.message&&<p>Ageing · {currentReports.aging.message}</p>}
    {(currentReports.balances.retry||currentReports.aging.retry)&&<button type="button" disabled={busy} className="min-h-11 rounded-lg border px-4 font-medium" onClick={()=>refreshReports(currentReports.invoices)}>Retry reports</button>}
   </div>}
   {partyBalances&&!partyBalances.accounts_receivable?.length&&!partyBalances.accounts_payable?.length&&<p className="mt-3 text-xs text-slate-500">No customer or supplier balances in the linked ledger.</p>}
    {partyAging?.accounts_receivable?.length>0&&<div className="mt-5"><h3 className="text-xs font-semibold">Receivables ageing · as of {partyAging.as_of}</h3><div className="mt-2 overflow-x-auto"><table className="min-w-[1250px] w-full text-left text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2 pr-3">Customer</th><th className="pr-3">Currency</th><th className="pr-3">Not due</th><th className="pr-3">1–30 days</th><th className="pr-3">31–60 days</th><th className="pr-3">61–90 days</th><th className="pr-3">91+ days</th><th className="pr-3">Undated</th><th className="pr-3">Credit notes</th><th className="pr-3">Debit notes</th><th className="pr-3">Customer credit</th><th>Outstanding</th></tr></thead><tbody>{partyAging.accounts_receivable.map((item,i)=><tr key={`${item.currency_code}:${item.party_id ?? `${item.party_name}:${i}`}`} className="border-b"><td className="py-2 pr-3 font-medium">{item.party_name}</td><td className="pr-3">{item.currency_code}</td><td className="pr-3">{((item.current_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_1_30_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_31_60_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_61_90_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_91_plus_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.undated_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.credit_note_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.debit_note_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.customer_credit_minor||0)/100).toFixed(2)}</td><td className="font-semibold">{((item.outstanding_minor||0)/100).toFixed(2)}</td></tr>)}</tbody></table></div></div>}
    {partyAging?.accounts_payable?.length>0&&<div className="mt-5"><h3 className="text-xs font-semibold">Payables ageing · as of {partyAging.as_of}</h3><div className="mt-2 overflow-x-auto"><table className="min-w-[1000px] w-full text-left text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2 pr-3">Supplier</th><th className="pr-3">Currency</th><th className="pr-3">Not due</th><th className="pr-3">1–30 days</th><th className="pr-3">31–60 days</th><th className="pr-3">61–90 days</th><th className="pr-3">91+ days</th><th className="pr-3">Undated</th><th className="pr-3">Supplier credits</th><th>Net payable</th></tr></thead><tbody>{partyAging.accounts_payable.map((item,i)=><tr key={`${item.currency_code}:${item.party_id ?? `${item.party_name}:${i}`}`} className="border-b"><td className="py-2 pr-3 font-medium">{item.party_name}</td><td className="pr-3">{item.currency_code}</td><td className="pr-3">{((item.current_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_1_30_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_31_60_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_61_90_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.overdue_91_plus_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.undated_minor||0)/100).toFixed(2)}</td><td className="pr-3">{((item.supplier_credit_minor||0)/100).toFixed(2)}</td><td className="font-semibold">{((item.net_payable_after_credits_minor||0)/100).toFixed(2)}</td></tr>)}</tbody></table></div></div>}
    {partyAging&&!partyAging.accounts_receivable?.length&&!partyAging.accounts_payable?.length&&<p className="mt-3 text-xs text-slate-500">No open receivables or payables in the linked ledger.</p>}
  </section>
  <section className="rounded-2xl border bg-white p-4 sm:p-5">
   <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-blue-700"/><h2 className="font-semibold">Double-entry accounting</h2></div>
   <p className="mt-1 text-xs text-slate-500">Manual journal drafts require at least two valid chart accounts and equal debits/credits before posting. Posted entries are immutable through this workflow.</p>
   <form onSubmit={createJournal} className="mt-4 grid gap-2 sm:grid-cols-2"><input className={field} required value={journal.description} onChange={e=>setJournal(v=>({...v,description:e.target.value}))} placeholder="Journal description"/><input className={field} type="date" required value={journal.date} onChange={e=>setJournal(v=>({...v,date:e.target.value}))}/><select className={field} required value={journal.debitAccount} onChange={e=>setJournal(v=>({...v,debitAccount:e.target.value}))}><option value="">Debit account</option>{data.chart_accounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select><select className={field} required value={journal.creditAccount} onChange={e=>setJournal(v=>({...v,creditAccount:e.target.value}))}><option value="">Credit account</option>{data.chart_accounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select><input className={field} type="number" min="0.01" step="0.01" required placeholder={"Amount ("+journal.currency+")"} value={journal.amount} onChange={e=>setJournal(v=>({...v,amount:e.target.value}))}/><select className={field} value={journal.currency} onChange={e=>setJournal(v=>({...v,currency:e.target.value}))}>{["INR","USD","GBP","AED","CAD","AUD","SGD"].map(x=><option key={x}>{x}</option>)}</select><button className={button} disabled={busy||!journal.debitAccount||!journal.creditAccount||journal.debitAccount===journal.creditAccount}>Create balanced draft</button></form>
   <div className="mt-4 space-y-2">{journals.map(j=><div key={j.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-xs"><span>{j.entry_number} · {j.entry_date} · {j.description} · {j.currency_code} · Dr {j.debits} / Cr {j.credits} · {j.status}</span>{j.status==="draft"&&<button className={outline} disabled={busy} onClick={()=>postJournal(j.id)}>Post journal</button>}</div>)}</div>
  </section>
  <section className="rounded-2xl border bg-white p-4 sm:p-5">
   <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">Accounting period control</h2></div>
   <p className="mt-1 text-xs text-slate-500">Close periods only after every statement is reconciled, draft journals are resolved and pending approvals are cleared. Closed periods reject later journal and statement writes at the database boundary.</p>
   {periodMode==="unavailable"&&<p role="alert">Accounting periods could not be loaded. <button className={outline} onClick={()=>load().catch(e=>setError(e.message))}>Retry</button></p>}
   {periodMode==="monthly"&&user?.role==="admin"&&<form onSubmit={closeMonth} className="mt-4 flex flex-wrap items-end gap-2">
    <label className="text-xs">Completed month<input type="month" required className={field} value={month} onChange={e=>setMonth(e.target.value)}/></label>
    <button disabled={busy||!month} className={button}>Review &amp; close month</button>
   </form>}
   {periodMode==="named"&&<>
   {["admin","accountant"].includes(user?.role)&&<form onSubmit={createPeriod} className="mt-4 grid gap-2 sm:grid-cols-4"><input className={field} required maxLength={80} placeholder="Period name (e.g. FY 2026)" value={periodForm.name} onChange={e=>setPeriodForm(v=>({...v,name:e.target.value}))}/><input className={field} required type="date" value={periodForm.start} onChange={e=>setPeriodForm(v=>({...v,start:e.target.value}))}/><input className={field} required type="date" value={periodForm.end} min={periodForm.start||undefined} onChange={e=>setPeriodForm(v=>({...v,end:e.target.value}))}/><button className={button} disabled={busy}>Create period</button></form>}</>}
   <div className="mt-3 space-y-2">{periods.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-xs"><span>{p.period_name&&<strong>{p.period_name} · </strong>}{p.period_start} to {p.period_end} · {p.status}{p.closed_at?" · closed "+new Date(p.closed_at).toLocaleString():""}</span>{p.status==="open"&&["admin","accountant"].includes(user?.role)&&<button className={outline} disabled={busy} onClick={()=>closePeriod(p.id)}>Review & close</button>}</div>)}{["named","monthly"].includes(periodMode)&&!periods.length&&<p className="text-xs text-slate-500">No accounting periods created yet.</p>}</div>
  </section>
  <section className="rounded-2xl border bg-white p-4 sm:p-5">
   <div className="flex items-center gap-2"><ArrowLeftRight className="h-5 w-5 text-violet-700"/><h2 className="font-semibold">FX rates & reconciliation</h2></div>
   <p className="mt-1 text-xs text-slate-500">Manual, dated FX snapshots are used for conversion. No live market rate is implied; reconciliation shows foreign bank balances and their base-currency equivalent when a rate exists.</p>
   <form onSubmit={saveFx} className="mt-4 grid gap-2 sm:grid-cols-5"><input className={field} required maxLength={3} placeholder="From" value={fxForm.from} onChange={e=>setFxForm(v=>({...v,from:e.target.value.toUpperCase()}))}/><input className={field} required maxLength={3} placeholder="To" value={fxForm.to} onChange={e=>setFxForm(v=>({...v,to:e.target.value.toUpperCase()}))}/><input className={field} required type="number" min="0.00000001" step="0.00000001" placeholder="Rate" value={fxForm.rate} onChange={e=>setFxForm(v=>({...v,rate:e.target.value}))}/><input className={field} required type="date" value={fxForm.date} onChange={e=>setFxForm(v=>({...v,date:e.target.value}))}/><button className={button} disabled={busy}>Save FX rate</button></form>
   <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[500px] text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Account</th><th>Balance</th><th>FX rate</th><th>Base equivalent</th></tr></thead><tbody>{fx.map(a=><tr key={a.bank_account_id} className="border-b"><td className="py-2">{a.bank_name} · {a.account_name}</td><td>{a.currency_code} {Number(a.balance).toLocaleString()}</td><td>{a.fx_rate??"Missing"}</td><td>{a.base_equivalent==null?"—":Number(a.base_equivalent).toLocaleString()+" "+a.base_currency}</td></tr>)}</tbody></table></div>
   <div className="mt-3 space-y-1">{rates.slice(0,10).map(r=><p key={r.id} className="text-xs text-slate-500">{r.from_currency}/{r.to_currency} · {r.rate} · {r.effective_date} · {r.source}</p>)}</div>
  </section>
  <WorkspaceEntityReports key={workspaceId} workspaceId={workspaceId} role={user?.role} locale={user?.locale_code} />
  {(error||notice)&&<p role={error?"alert":"status"} className={"rounded-lg p-3 text-sm "+(error?"bg-red-50 text-red-700":"bg-emerald-50 text-emerald-700")}>{error||notice}</p>}
 </div>;
}
