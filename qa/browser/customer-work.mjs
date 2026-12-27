import {verifyInvoiceStarts} from './invoice-starts.mjs'
import assert from 'node:assert/strict'
export async function customerWork(p,o,r,check){
 const click=name=>p.getByRole('button',{name:new RegExp(name,'i')}).filter({visible:true}).first().click({timeout:9500})
 const field=name=>p.getByPlaceholder(name,{exact:true}).filter({visible:true}).first()
 const shown=text=>p.getByText(text,{exact:true}).filter({visible:true}).first().waitFor({timeout:8500})
 await check(p,r,'client',async()=>{
   await p.goto(o+'/workspace/crm')
   await click('Add client')
   const name='Elm Retail '+r.id
   await field('Client name').fill(name)
   await field('Company').fill('Elm Supplies')
   await click('Save client')
   await shown(name)
   await p.reload()
   await field('Search clients…').fill('Elm')
   await shown(name)
 })
 await check(p,r,'lead',async()=>{
   await p.goto(o+'/workspace/crm')
   await click('Lead Management')
   await click('Add new lead')
   const name='Willow Buyer '+r.id
   await field('Lead name').fill(name)
   await field('Business name').fill('Willow Store')
   await field('lead@example.com').fill('willow@example.test')
   await field('What do they need?').fill('Printer paper')
   await field('0').fill('350')
   const write=p.waitForResponse(x=>x.url().includes('/workspace-records')&&x.request().postData()?.includes(name),{timeout:12000}).catch(()=>null)
   await click('Save lead')
   const res=await write
   r.leadHttp=res?.status()
   assert(res?.ok(),'No confirmed lead write')
   const lead=(await res.json()).record
   assert.equal(lead.name,name)
   assert.equal(Number(lead.value),350)
   await shown(name)
   await p.reload()
   await click('Lead Management')
   await field('Search leads by name, company or contact…').fill('Willow')
   await shown(name)
 })
 await check(p,r,'task',async()=>{
   await p.goto(o+'/workspace/tasks')
   const name='Reconcile stock '+r.id
   await p.locator('input[name=title]').first().fill(name)
   await p.locator('input[name=due_date]').first().fill('2026-12-31')
   await click('Create task')
   const status=p.getByLabel('Status for '+name,{exact:true}).first()
   await status.waitFor({timeout:7000})
   const choice=await status.locator('option').nth(1).getAttribute('value')
   assert.notEqual(await status.inputValue(),choice)
   const saved=p.waitForResponse(x=>x.url().includes('/rpc/')&&x.request().postData()?.includes('previous_status'),{timeout:8000}).catch(()=>null)
   await status.selectOption(choice)
   await saved
   await p.reload()
   assert.equal(await status.inputValue({timeout:8000}),choice)
   r.taskStatus=choice
 })
 await verifyInvoiceStarts(p,o,r,check)
 await check(p,r,'mobile',async()=>{
  await p.setViewportSize({width:360,height:800})
  await p.emulateMedia({reducedMotion:'reduce'})
  r.overflow=[]
  for(const route of ['books','hr','tasks','crm','payroll','reports']){
    await p.goto(o+'/workspace/'+route)
    await p.locator('h1,h2,h3').filter({visible:true}).first().waitFor({timeout:11000})
    await p.waitForTimeout(500)
    const width=await p.evaluate(()=>document.documentElement.scrollWidth)
    if(width>360)r.overflow.push([route,width])
    await p.screenshot({path:'qa-results/'+r.id+'-'+route+'-360.png'})
  }
  for(const route of ['bank-accounting',...(r.id==='IN-01'?['gst-compliance']:[])]){
    await p.goto(o+'/platform/finance/'+route)
    const target=route==='bank-accounting'?p.getByPlaceholder('Bank name',{exact:true}):p.getByLabel('Period start',{exact:true})
    await target.first().waitFor({timeout:13000})
    const width=await p.evaluate(()=>document.documentElement.scrollWidth)
    if(width>360)r.overflow.push([route,width])
  }
  assert.deepEqual(r.overflow,[])
 })
}
