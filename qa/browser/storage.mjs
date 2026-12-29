import {execFileSync} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function startStorage(anon,service){
 const {PGUSER,PGHOST,PGDATABASE,PGPORT,PGPASSWORD,QA_SECRET,GITHUB_ACTIONS}=process.env
 assert(GITHUB_ACTIONS==='true' && PGHOST==='127.0.0.1' && PGDATABASE==='plivex_migration_replay' && PGPORT==='5434')
 // A freshly created storage DB avoids conflicting migration histories on the replay image.
 execFileSync('createdb',['-h','127.0.0.1','-p','5434','-T','template0','qa_objects'])
 execFileSync('psql',['-X','-h','127.0.0.1','-p','5434','-d','qa_objects','-v','ON_ERROR_STOP=1','-c','alter database qa_objects set search_path to storage,public,extensions; create schema if not exists auth; create table if not exists auth.users(id uuid primary key); create schema if not exists storage; grant usage on schema storage to service_role; alter default privileges in schema storage grant select,insert,update,delete on tables to service_role; alter default privileges in schema storage grant usage,select on sequences to service_role; create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;'])
 const settings={
  ANON_KEY:anon,SERVICE_KEY:service,PGRST_JWT_SECRET:QA_SECRET,AUTH_JWT_SECRET:QA_SECRET,
  POSTGREST_URL:'http://127.0.0.1:3000',
  DATABASE_URL:'postgres://'+encodeURIComponent(PGUSER)+':'+encodeURIComponent(PGPASSWORD)+'@127.0.0.1:5434/qa_objects',
  DATABASE_SEARCH_PATH:'storage,public,extensions', STORAGE_BACKEND:'file', FILE_STORAGE_BACKEND_PATH:'/var/lib/storage',
  FILE_SIZE_LIMIT:'10485760',TENANT_ID:'stub', REGION:'local',GLOBAL_S3_BUCKET:'local',
  ENABLE_IMAGE_TRANSFORMATION:'false', HOST:'127.0.0.1', PORT:'5000'
 }
 const docker=(args)=>execFileSync('docker',args,{env:{...process.env,...settings},stdio:'pipe'})
 try{
  docker(['run','--name','qa-object-storage','-d','--network','host','--tmpfs','/var/lib/storage',...Object.keys(settings).flatMap(k=>['-e',k]),'supabase/storage-api:v1.25.7'])
 }catch(e){
  throw new Error(/manifest unknown/i.test(String(e.stderr))?'Storage image unavailable':'Storage container did not start')
 }
 process.on('exit',()=>{try{docker(['rm','-f','qa-object-storage'])}catch{}})
 for(let i=0;i<50;i++){
  const res=await fetch('http://127.0.0.1:5000/bucket',{headers:{Authorization:'Bearer '+service,apikey:service}}).catch(()=>null)
  if(res?.ok && Array.isArray(await res.json())){console.log('Isolated Storage API ready');
   // Local Storage has its own pg database. Mirror only actual bank file metadata for the replay RPC.
   execFileSync('psql',['-X','-d','qa_objects','-v','ON_ERROR_STOP=1','-c',`
    insert into storage.buckets(id,name,public) values ('bank-statements','bank-statements',false);
    grant usage on schema storage to authenticated;
    grant select,insert,update on storage.objects to authenticated;
    grant select on storage.buckets to authenticated;
    create policy qa_csv on storage.objects for all to authenticated using (bucket_id='bank-statements') with check (bucket_id='bank-statements');
   `])
   return}
  if(i===3 && res?.status===400){
   execFileSync('psql',['-X','-h','127.0.0.1','-p','5434','-d','qa_objects','-v','ON_ERROR_STOP=1','-c','grant select,insert,update,delete on storage.buckets,storage.objects to service_role;'])
  }
  if(i===49){
   console.log('Bucket schema',execFileSync('psql',['-X','-h','127.0.0.1','-p','5434','-d','qa_objects','-Atc',"select schemaname from pg_tables where tablename='buckets'"]).toString())
   const {spawnSync}=await import('node:child_process')
   const logs=['qa-object-storage','plivex-global-candidate'].map(name=>{
    const result=spawnSync('docker',['logs','--tail','100',name],{encoding:'utf8'})
    return result.stdout+' '+result.stderr
   }).join(' ').replaceAll('\\"','"')
   console.log('Storage prerequisites',logs.match(/(?:relation|schema|role|column|function|extension|type) [a-z0-9_."(), ]{1,90}does not exist/ig)?.slice(-3))
   console.log('DB error codes',logs.match(/"code":"[A-Z0-9]{5}"/g)?.slice(-3),logs.match(/(?:relation|schema|role|column|function|extension) "[a-z0-9_.]+" (?:already exists|does not exist)/ig)?.slice(-3))
   const markers=logs.match(/permission denied|already exists|does not exist|authentication failed|ECONNREFUSED|Invalid JWT|migration failed|missing required|must be owner/ig)||[]
   throw new Error('Storage readiness failed '+(res?.status||'offline')+' '+[...new Set(markers)].join(','))
  }
  await sleep(1000)
 }
}
