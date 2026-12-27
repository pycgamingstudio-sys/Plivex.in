// Capture only names of selected columns and known error codes; no IDs or response bodies.
export function diagnostics(page,result){
 page.on('response',async res=>{
  if(res.status()<400){
   if(new URL(res.url()).pathname==='/functions/v1/workspace-stage3' && res.request().method()==='POST')result.registryResponse=res.status()
   return
  }
  const url=new URL(res.url())
  if(['/functions/v1/workspace-approvals','/functions/v1/get-team-presence','/functions/v1/workspace-stage3','/functions/v1/workspace-supplier-portal','/functions/v1/workspace-platform'].includes(url.pathname)){
   result.serviceProblems??={}
   result.serviceProblems[url.pathname.split('/').pop()]=res.status()
   if(res.status()>=500)result.serviceHealth='failed'
  }
  if(!['/rest/v1/profiles','/functions/v1/workspace-records','/functions/v1/owner-controls'].includes(url.pathname))return
  const key=url.pathname.split('/').pop()
  const columns=(url.searchParams.get('select')||'').split(',').filter(x=>/^[a-z_]{2,32}$/.test(x))
  const route=new URL(page.url()).pathname.split('/').filter(x=>/^[a-z-]{2,32}$/.test(x)).slice(0,2)
  let data={}
  try{data=await res.json()}catch{}
  const code=/^(?:PGRST[0-9]+|[A-Z0-9]{5}|[A-Z_]{4,40})$/.test(data?.code)?data.code:'unknown'
  if(key==='profiles'&&res.status()===400)result.profileRead='failed'
  if(key==='owner-controls'&&res.status()===503)result.ownerAvailability='failed'
  if(key==='workspace-records'&&res.status()===409)result.countryGuard=String(data.error).includes('Choose and save your Workspace country')?'pre-setup':'other'
  result.diagnostics??={}
  result.diagnostics[key]??={route,status:res.status(),method:res.request().method(),columns,code}
 })
}
