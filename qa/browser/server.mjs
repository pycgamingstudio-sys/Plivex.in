import {startStorage} from './storage.mjs'
import {createServer,request} from 'node:http'
import {createHmac} from 'node:crypto'
import {spawn,execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {connect} from 'node:net'
import assert from 'node:assert/strict'
export const origin='http://127.0.0.1:5173'
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
function token(role) {
 const body=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role,exp:Math.floor(Date.now()/1000)+4200,iss:'supabase'})
 return body+'.'+createHmac('sha256',process.env.QA_SECRET).update(body).digest('base64url')
}
const services=new Map([['/auth/v1',9999],['/rest/v1',3000]])
const handlers=['ensure-owner-role','global-auth-context','list-invoices','workspace-records','get-workspace-team','ping-presence','track-staff-action','owner-controls','save-invoice','global-invoices','global-business-records','workspace-india-compliance','record-invoice-payment','send-team-invite','verify-invite-code','workspace-approvals','get-team-presence','workspace-stage3','workspace-supplier-portal','workspace-platform','workspace-email-readiness','platform-tax-publisher','send-payment-reminder','sweep-workspace-business-insights']
async function ready(port){
 for(let i=0;i<120;i++){
   if(await new Promise(resolve=>{
     const conn=connect(port,'127.0.0.1',()=>{conn.destroy();resolve(true)})
     conn.once('error',()=>resolve(false))
   }))return
   await sleep(500)
 }
 throw Error('Local service unavailable on '+port)
}
export async function start(){
 assert(process.env.GITHUB_ACTIONS==='true' && process.env.PGHOST==='127.0.0.1' && process.env.QA_SECRET?.length===64)
 assert(process.env.PGDATABASE==='plivex_migration_replay' && process.env.PGPORT==='5434')
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-f','supabase/migrations/20261227110000_linked_party_reports.sql'],{stdio:'inherit'})
 const anon=token('anon')
 const env={PATH:process.env.PATH,HOME:process.env.HOME,CI:'true'}
 execFileSync('node_modules/.bin/vite',['build'],{env:{...env,VITE_APP_EDITION:'unified',VITE_SUPABASE_URL:origin,VITE_SUPABASE_ANON_KEY:anon,VITE_API_BASE_URL:origin,VITE_ASSISTANT_API_BASE_URL:origin},stdio:['ignore','ignore','inherit']})
 spawn('node_modules/.bin/vite',['preview','--host','127.0.0.1','--port','4173','--strictPort'],{env:{...env,VITE_APP_EDITION:'unified'},stdio:'ignore'})
 for(const [i,name] of handlers.entries()){
   const port=8200+i
   const root='supabase/functions/'+name+'/'
   const entry=root+'browser-local.ts'
   // Only the listening socket changes. Keep actual authorization and DB logic.
   writeFileSync(entry,readFileSync(root+'index.ts','utf8').replace('Deno.serve(', 'Deno.serve({hostname:"127.0.0.1",port:'+port+'}, '))
   services.set('/functions/v1/'+name,port)
   spawn('deno',['run','--no-config','--allow-env','--allow-net=127.0.0.1',entry],{env:{...env,OWNER_AUTH_USER_ID:'00000000-0000-4000-8000-000000000091',SUPABASE_URL:origin,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:token('service_role')},stdio:['ignore','ignore','inherit']})
 }
 await startStorage(anon,token('service_role'))
 services.set('/storage/v1',5000)
 const observed=new Set()
 const gateway=createServer((req,res)=>{
   if(req.headers.host!=='127.0.0.1:5173'||(req.headers.origin && req.headers.origin!==origin)){res.writeHead(403).end();return}
   const path=req.url.split('?')[0]
   const prefix=[...services.keys()].find(k=>path===k||path.startsWith(k+'/'))
   if(!prefix && /^\/(functions|rest|auth|storage|realtime)\//.test(path)){res.writeHead(503).end();return}
   if(path==='/rest/v1/rpc/main_workspace_import_bank_statement_with_report'){
     assert.equal(process.env.PGDATABASE,'plivex_migration_replay')
     const input=execFileSync('psql',['-X','-d','qa_objects','-Atc',"copy (select bucket_id,name from storage.objects where bucket_id='bank-statements') to stdout"])
     execFileSync('psql',['-X','-v','ON_ERROR_STOP=1'],{input:Buffer.concat([Buffer.from("begin; create temp table files(bucket_id text,name text); copy files from stdin;\n"),input,Buffer.from("\\.\ninsert into storage.objects(bucket_id,name) select bucket_id,name from files f where not exists(select 1 from storage.objects o where o.bucket_id=f.bucket_id and o.name=f.name); commit;\n")])})
   }
   const headers={...req.headers}
   delete headers.origin
   const upstream=request({hostname:'127.0.0.1',port:services.get(prefix)||4173,path:prefix?('/'+req.url.slice(prefix.length).replace(/^\//,'')):req.url,headers,method:req.method},r=>{
     if(prefix && r.statusCode>=400 && !observed.has(path)){
       observed.add(path)
       let buf=''
       r.on('data',b=>{if(buf.length<1000)buf+=b})
       r.on('end',()=>{
         try{
          const {code,message,error}=JSON.parse(buf)
          const issue=String(message||error||'').replace(/[^a-z0-9_ .:-]/gi,'').slice(0,110)
          if(prefix==='/rest/v1'||prefix.startsWith('/functions/'))console.log('QA issue',path.split('?')[0].slice(0,54),r.statusCode,String(code).slice(0,12),/^(PLAN_LIMIT_REACHED|PLAN_FEATURE_LOCKED|Invite already used|User already bound to another workspace|Invite expired|role |permission denied|column |Could not find|relation |invalid input|invalid_invoice_ledger_amounts|Complete your legal|Confirm |An invoice |Due date |invalid |Commercial issuance|At least|Tax |Customer |Choose and save|Country identity|Workspace |Failed to|new row|function |schema |cannot |unrecognized|Database |record |missing |no schema|violates |invalid schema)/i.test(issue)?issue:'redacted')
         }catch{console.log('QA issue',prefix,r.statusCode,'non-json')}
       })
     }
     res.writeHead(r.statusCode,r.headers);r.pipe(res)
   })
   upstream.on('error',()=>res.writeHead(502).end())
   req.pipe(upstream)
 })
 gateway.listen(5173,'127.0.0.1')
 await Promise.all([...services.values(),4173,5173].map(ready))
}
