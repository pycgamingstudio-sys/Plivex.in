import assert from 'node:assert/strict'
export async function apps(p,o,r,check){
 await check(p,r,'directory',async()=>{
  const url=o+'/workspace/apps'
  const links=p.locator('section[aria-labelledby^="apps-"] a[data-module-group]')
  const search=p.getByRole('searchbox',{name:'Search apps',exact:true})
  const ready=()=>links.first().waitFor({timeout:14000})
  await p.goto(url)
  await ready()
  const list=await links.evaluateAll(items=>items.map(el=>[el.innerText.trim(),el.getAttribute('href')]))
  r.routeCount=list.length
  assert(list.length>10)
  r.searches=0
  for(const [word,dest] of [['कर्मचारी','/workspace/hr'],['payslip','/workspace/payroll'],['बिल','/workspace/sales'],['stock','/workspace/stock'],['GSTR2B','/platform/finance/gst-compliance'],['GSTR-3B','/platform/finance/gst-compliance']]){
   await search.fill(word)
   const match=links.and(p.locator('a[href="'+dest+'"]'))
   if(word.startsWith('GSTR')&&!r.id.startsWith('IN'))assert.equal(await match.count(),0)
   else await match.first().waitFor({timeout:4500})
   r.searches++
  }
  await search.fill('xxxxxxxxunlisted')
  await p.getByText('No matching apps',{exact:true}).waitFor()
  await p.getByRole('button',{name:'Clear',exact:true}).first().click()
  await ready()
  assert.equal(await links.count(),list.length)
  r.visits=0;r.issues=[];r.wide=[]
  for(const [name,path] of list){
   assert(path.startsWith('/')&&!path.startsWith('//'))
   try{
    const link=links.and(p.getByRole('link',{name,exact:true})).first()
    await link.click({timeout:5500})
    await p.waitForURL(u=>u.pathname!=='/workspace/apps',{timeout:5500})
    await p.locator('h1,h2,h3,[role=heading]').filter({visible:true}).first().waitFor({timeout:7500})
    await p.waitForTimeout(380)
    const info=await p.evaluate(()=>({bad:/page not found|404 not found|something went wrong|application error|unexpected application error/i.test(document.body.innerText),wide:document.documentElement.scrollWidth>361}))
    if(info.wide)r.wide.push(name)
    if(info.bad||['/login','/register','/workspace/apps'].includes(new URL(p.url()).pathname))r.issues.push([name,'landing'])
    else r.visits++
   }catch(e){r.issues.push([name,e.name])}
   if(new URL(p.url()).pathname!=='/workspace/apps')await p.goBack({timeout:4500}).catch(()=>{})
   if(!await search.isVisible().catch(()=>false))await p.goto(url)
   await ready()
  }
  console.log('APP_AUDIT',r.id,r.routeCount,r.visits,JSON.stringify(r.issues),JSON.stringify(r.wide))
  assert.equal(r.visits,list.length)
  assert.deepEqual(r.wide,[])
 })
}
