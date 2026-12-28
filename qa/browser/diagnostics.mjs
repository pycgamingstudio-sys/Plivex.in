// Capture only names of selected columns and known error codes; no IDs or response bodies.
export function diagnostics(page,result){
 page.on('response',async res=>{
  const endpoint=new URL(res.url()).pathname
  if(res.request().method()!=='OPTIONS' && ["/functions/v1/workspace-email-readiness","/functions/v1/platform-tax-publisher","/functions/v1/send-payment-reminder","/functions/v1/sweep-workspace-business-insights"].includes(endpoint)){
   result.localServices??={}
   result.localServices[endpoint.split('/').pop()]=res.status()
   if(endpoint.endsWith('/platform-tax-publisher') && res.request().method()==='POST'){
    result.publisherDenied=res.status()===403
    if(!result.publisherDenied)result.serviceHealth='failed'
   }
   if(res.status()>=500)result.serviceHealth='failed'
  }
  if(endpoint==='/rest/v1/billing_addresses' && res.status()>=400)result.addressRead='failed'
  const isStage3=new URL(res.url()).pathname==='/functions/v1/workspace-stage3' && res.request().method()==='POST'
  let action
  if(isStage3)try{action=res.request().postDataJSON()?.action}catch{}
  if(res.status()<400){
   if(action==='vault.list')result.vaultList=res.status()
   if(action==='integrations.list')result.registryResponse=res.status()
   return
  }
  const url=new URL(res.url())
  if(['/functions/v1/workspace-approvals','/functions/v1/get-team-presence','/functions/v1/workspace-stage3','/functions/v1/workspace-supplier-portal','/functions/v1/workspace-platform'].includes(url.pathname)){
   result.serviceProblems??={}
   result.serviceProblems[url.pathname.split('/').pop()]=res.status()
   if(res.status()>=500){
    result.serviceHealth='failed'
    if(isStage3){
     let code
     try{code=(await res.json()).error}catch{}
     const reason=['STORAGE_UNAVAILABLE','INTEGRATION_REGISTRY_UNAVAILABLE','SERVICE_NOT_CONFIGURED'].includes(code)?code:'unknown'
     const operation=['vault.list','integrations.list','vault.upload'].includes(action)?action:'other'
     result.stage3Failures??={}
     result.stage3Failures[operation]=reason
     console.log('Stage3 result',result.id,operation,res.status(),reason)
    }
   }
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
