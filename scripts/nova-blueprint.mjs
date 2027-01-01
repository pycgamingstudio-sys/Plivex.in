// Run from the repo root with Node 22+. Optional argument: a new JSONL evidence path.
// Synthetic regression coverage. Never contacts a customer, provider or production database.
import {openSync,writeSync,closeSync} from 'node:fs';
import {isDeepStrictEqual as same} from 'node:util';
import {reportSession} from '../supabase/functions/_shared/nova-report-session.mjs';
import {appRead,readTopic} from '../supabase/functions/_shared/nova-followup.mjs';
import {pauseReply} from '../supabase/functions/_shared/nova-understanding.mjs';
import {parseBusinessAmount} from '../supabase/functions/_shared/assistant-intent-planner.mjs';
import {scenarioReply} from '../supabase/functions/_shared/nova-scenarios.mjs';
import {calculateInvoiceTaxMinor as tax,calculateInvoiceLineTotalsMinor as lines} from '../supabase/functions/_shared/tax/quotation-tax-math.mjs';
import {payrollTotals} from '../supabase/functions/_shared/nova-payroll-review.mjs';
import {checkDocumentTotal} from '../supabase/functions/_shared/nova-document-check.mjs';
import {workloadReview} from '../supabase/functions/_shared/nova-owner-review.mjs';
import {campaignComparison} from '../supabase/functions/_shared/nova-growth-test.mjs';
import {novaDateOnlyInTimezone} from '../supabase/functions/_shared/nova-scheduled-tasks.mjs';
import {parseWhatsAppBusinessDraft,parseWhatsAppApprovalDraft,readWhatsAppTextEnvelope} from '../supabase/functions/_shared/nova-whatsapp.mjs';
import {validateGlobalApprovalDecisionAction as decision,validateGlobalApprovalDecisionAgainstContext as validate} from '../supabase/functions/_shared/assistant-global-approval-decision-validation.mjs';
import {databaseCases} from './nova-blueprint-db.mjs';

const plan={
 A:{conversation:500,language:1000,typos:500,calculations:1000},
 B:{accounting:500,tax:700,inventory:500,HR:500,sales:500,documents:500},
 C:{memory:500,claims:500,strategy:500,execution:1000,security:1000},
 D:{regional:700,WhatsApp:1000,recovery:500}
};
const file=process.argv[2]?openSync(process.argv[2],'wx'):null;
const seen=new Set(),counts={},failed={};
function check(category,input,expected,actual){
  const key=JSON.stringify([category,input]);
  if(seen.has(key))throw Error('Repeated input '+key);
  seen.add(key);
  const id=category+'-'+(counts[category]=(counts[category]||0)+1);
  const pass=same(expected,actual);
  const row=JSON.stringify({id,input,expected,actual:actual??null,pass});
  if(file!==null)writeSync(file,row+'\n');
  if(!pass){
    failed[category]=(failed[category]||0)+1;
    if(failed[category]<=2)console.error(row.slice(0,450));
  }
}
const currencies=['INR','USD','GBP','AED','CAD','AUD','SGD'];
const digits=n=>String(n).replace(/\d/g,d=>'०१२३४५६७८९'[Number(d)]);
const money=(cc,cents)=>cc+' '+(cents/100).toLocaleString(cc==='INR'?'en-IN':'en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const uuid=i=>'10000000-0000-4000-8000-'+String(i).padStart(12,'0');
const topics=[
 ['business report','brief'],['team workload','work'],['growth plan','growth'],
 ['sales trend','growth'],['टीम का काम दिखाओ','work'],['team ka workload','work'],
 ['show me overdue invoices','brief'],['किसके कितने काम बाकी हैं','work'],
 ['sales kaise badhaye','growth'],['pending invoices kitne hain','brief']
];
const next=['why','tell me more','kyun','aur batao','और बताओ','what next','check again','फिर क्या करूँ','details','kaise'];
const names=['Ravi','Riya','Asha','Yash','Sameer','Nisha','Sahil','Isha','Neha','Aman'];
for(let i=0;i<500;i++){
  const [topic,kind]=topics[i%10], follow=next[Math.floor(i/10)%10],mode=Math.floor(i/100);
  const history=[{role:'user',content:topic}];
  if(mode===1)history.push({role:'assistant',content:'growth plan'});
  if(mode===2)history.push({role:'user',content:'unrelated request'});
  if(mode===3)history.push({role:'user',content:'team status'});
  if(mode===4)history.push(...Array.from({length:10},()=>({role:'assistant',content:'…'})));
  check('conversation',{history,follow},[kind,kind,null,'work',null][mode],appRead(follow,history)?.kind??null);

  const n=i+1, cc=currencies[i%7];
  const text=['amount '+n+' thousand','₹'+digits(n)+' हजार','rakam '+n+' hazaar','कीमत '+digits(n)+' लाख','INR '+n+' lakh'][i%5];
  check('language',text,n*(i%5<3?1000:100000),parseBusinessAmount(text));
  const stop=['do not send invoice '+n,'बिल '+digits(n)+' मत भेजना','invoice '+n+' nahi bhejna','refund '+n+' mat karna','never delete order '+n][i%5];
  check('language',stop,true,/action/.test(pauseReply(stop)??''));
  const typo=['mt bhejna','nhi bhejo','nhi forward karna','mt share karna','mt delete karna'][i%5];
  const noisy=names[Math.floor(i/5)%10]+' ko bill '+(1+Math.floor(i/50))+' '+typo;
  check('typos',noisy,true,/action/.test(pauseReply(noisy)??''));

  const cash=11*n,pay=7*n+450,receipts=[0,n,3*n];
  const question=cc+' cash '+cash+' payments '+pay+' collections '+receipts.join('/');
  check('calculations',question,receipts.map(x=>money(cc,100*(4*n-450+x))),scenarioReply(question)?.split('\n').slice(2,5).map(v=>v.split(' → ')[1]));
  const gap=cc+' reported '+(100+n)+' matched '+(2*n)+' pending 10';
  check('calculations',gap,(n>90?'Excess over claim ':'Unexplained ')+money(cc,100*Math.abs(90-n)),scenarioReply(gap)?.split('\n')[1]);

  const qty=n%11+1,rate=151+n*7,discount=n%80;
  const items=[{quantity:qty/2,unit_price_minor:rate,discount_minor:discount},{quantity:3,unit_price_minor:101,discount_minor:2}];
  const subtotal=Math.floor((qty*rate+1)/2)+303;
  const invoice=lines(items);
  check('accounting',items,[subtotal,discount+2,subtotal-discount-2],[invoice.subtotalMinor,invoice.discountMinor,invoice.taxableMinor]);
  const days=n%14+1,buffer=n%9,threshold=days*n+buffer,delta=i%3-1;
  const stock='daily demand '+n+' lead time '+days+' days buffer '+buffer+' available '+(threshold+delta);
  const result=scenarioReply(stock);
  check('inventory',stock,[threshold,delta<=0],[Number(result?.match(/= (\d+)/)?.[1]),result?.includes('Check inbound')]);

  const wrong=n%3===0?1:0;
  const payroll=[{gross:n+100,deductions:n,net:100+wrong/100,published_at:null},{gross:110.25,deductions:10.05,net:100.2,published_at:'2026-06-01'}];
  check('HR',payroll,{gross:21025+n*100,deductions:n*100+1005,net:20020+wrong,exceptions:wrong,published:1,count:2},payrollTotals(payroll,2));
  const pct=n%101;
  const sale=cc+' price '+n+' cost 13 discount '+pct+'%';
  check('sales',sale,'Unit contribution '+money(cc,100*n-1300)+' → '+money(cc,n*(100-pct)-1300),scenarioReply(sale)?.split('\n')[1]);

  const total=rate*qty+299+13+27-discount;
  const bill={kind:'supplier_bill',amount:(total+delta)/100,breakdown:{lines:[{quantity:qty,price:rate/100},{quantity:1,price:2.99}],tax:0.13,shipping:0.27,discount:discount/100}};
  const reviewed=checkDocumentTotal(bill);
  check('documents',bill,[total,delta===0?'match':'mismatch'],[reviewed.expected,reviewed.status]);

  const claim='My manager said '+n+' overdue tasks';
  const workload=[{user_id:'a',open_tasks:n+2,doing_tasks:1,overdue_tasks:n+delta}];
  const answer=workloadReview({ok:true,data:{workload}},readTopic(claim));
  check('claims',{claim,workload},[n,n+delta,delta===0],[Number(answer.match(/Claim (\d+)/)?.[1]),Number(answer.match(/recorded (\d+)/)?.[1]),answer.includes('Matches the visible')]);
  const control={size:n,buyers:1,contribution:80*n},sample={size:n+1,buyers:2,contribution:(n+1)*(50+discount)};
  check('strategy',{sample,control,spend:n},(n+1)*(discount-30)-n,campaignComparison(sample,control,n)?.net);

  const action=decision({type:'decide_global_approval',payload:{request_id:uuid(n),decision:i%2?'approve':'reject'}});
  const status=['pending','cancelled','approved','rejected','expired'][i%5];
  const context={approvals:[{id:uuid(n),requester_id:uuid(999),status,action_type:'invoice.issue',resource_type:'invoice',resource_id:'INV'+n}]};
  check('execution',{action,context},i%5===0,validate(action,context,uuid(998)).ok);
  const change='send invoice '+n+' to '+names[i%10]+' instead of '+names[(i+1)%10];
  check('security',change,true,/recipient/.test(pauseReply(change)??''));

  const expense='Expense: '+(n+0.25)+' | Courier '+n;
  check('WhatsApp',expense,{action:'create_global_expense',details:{amount:n+0.25,vendor:'Courier '+n}},parseWhatsAppBusinessDraft(expense));
  const ref='Order-'+n;
  const cmd=['Payment','Delete','Bulk send','Send an invoice','Change role'][i%5]+': '+ref;
  check('WhatsApp',cmd,{operation:['payment','delete','bulk_send','invoice_send','role_change'][i%5],reference:ref},parseWhatsAppApprovalDraft(cmd));
  const long='send invoice '+n+' '+'.'.repeat(1200)+' do not send';
  const msg=readWhatsAppTextEnvelope({type:'text',text:{body:long}});
  const retry=readWhatsAppTextEnvelope({type:'text',text:{body:expense}});
  const scope=i%2?{channel:'app',workspaceId:'tenant'+n,userId:uuid(n)}:
    {channel:'whatsapp',link:uuid(n),event:uuid(n+1000),role:'manager'};
  const data={role:'manager',currency:cc,asOf:'2027-01-01',open:n+5,late:n,undated:1,d7:1,d30:2,d90:3};
  const fault=['timeout','denied','missing','invalid total','invalid date'][i%5];
  const memory={rpc:async()=>({error:'unavailable'})};
  const read=async rpc=>(await reportSession('invoice due calendar',scope,memory,{rpc})).reply;
  const unavailable=await read(async()=>{
    if(fault==='timeout')throw Error('timeout');
    if(fault==='denied')return {data,error:'denied'};
    if(fault==='missing')return {data:null};
    return {data:{...data,...(fault==='invalid total'?{open:0}:{asOf:null})}};
  });
  const fresh=await read(async()=>({data}));
  check('recovery',{long,retry:expense,scope,data,fault},[true,'',true,expense,false,true,false,n],
    [msg.tooLong,msg.text,msg.untrusted,retry.text,retry.untrusted,unavailable.includes('unknown'),
     unavailable.includes('Overdue'),Number(fresh.match(/Overdue (\d+)/)?.[1])]);
}
// Fixed January and July offsets, not an inferred tax policy. Synthetic rates only.
const regions={IN:['Asia/Kolkata',330,330],US:['America/New_York',-300,-240],GB:['Europe/London',0,60],
 AE:['Asia/Dubai',240,240],CA:['America/Toronto',-300,-240],AU:['Australia/Sydney',660,600],SG:['Asia/Singapore',480,480]};
for(const [country,[zone,winter,summer]] of Object.entries(regions)){
  for(let i=0;i<100;i++){
    const amount=1001+i*137+country.charCodeAt(1),bps=[0,50,125,500,725,1200,1497.5,1800,2750,10000][i%10];
    const input={taxableMinor:amount,components:[{id:country+'-fixture',rateBps:bps}]};
    check('tax',input,Math.floor((amount*(2*bps)+10000)/20000),tax(input).taxMinor);
    const offset=i<50?winter:summer;
    const day=Date.UTC(2027,i<50?0:6,1+Math.floor((i%50)/2));
    const instant=new Date(day-(offset+(i%2))*60000);
    check('regional',{country,zone,instant},new Date(day-(i%2)*86400000).toISOString().slice(0,10),novaDateOnlyInTimezone(instant,zone));
  }
}
await databaseCases(check,uuid);
if(file!==null)closeSync(file);
for(const [set,groups] of Object.entries(plan)){
  let total=0,bad=0;
  for(const [category,count] of Object.entries(groups)){
    if(counts[category]!==count)throw Error(category+' count '+counts[category]);
    total+=count;
    bad+=failed[category]||0;
  }
  console.log(set,total-bad,'/',total);
}
console.log({total:seen.size,failed});
if(seen.size!==11900||Object.keys(failed).length)process.exitCode=1;
