import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
export async function readPlans(page,origin,r,check){
 assert.equal(process.env.PGDATABASE,'plivex_migration_replay')
 assert(/^[A-Z]{2}-01$/.test(r.id))
 r.plans={}
 await page.setViewportSize({width:1280,height:800})
 for(const tier of ['business','pro','plus','free']){
  await check(page,r,'tier_'+tier,async()=>{
   execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-v','qa_email=shop-'+r.id.toLowerCase()+'@example.test','-v','qa_level='+tier,'-f','qa/browser/sql/qa-tier.sql'],{stdio:['ignore','ignore','pipe']})
   const access=page.waitForResponse(x=>x.url().includes('/rpc/get_access_status'),{timeout:11000}).catch(()=>null)
   await page.goto(origin+'/workspace/payroll')
   const result=await access
   assert(result?.ok(),'Access check unavailable')
   const data=await result.json()
   const row=r.plans[tier]={actual:data.plan,payroll:data.features?.payroll,team:data.features?.team,multi:data.features?.multi_currency,seats:data.limits?.employees}
   assert.equal(row.actual,tier)
   const gate=page.getByRole('button',{name:/Payroll · Available in Business/}).first()
   const unlocked=page.getByRole('heading',{name:/Employee payroll|Payroll · .*Beta/}).first()
   await (tier==='business'?unlocked:gate).waitFor({timeout:10000})
   row.payrollUI=tier==='business'?'open':'locked'
   await page.goto(origin+'/team-management')
   const invite=page.getByRole('button',{name:'Add team member',exact:true}).first()
   if(tier!=='free')await invite.waitFor({timeout:9000})
   else await page.getByRole('heading').first().waitFor()
   row.invite=await invite.isVisible()
   await page.goto(origin+'/workspace/messages')
   const select=page.getByLabel(/Audience/).first()
   await select.waitFor({timeout:7500})
   row.chat=await select.locator('option').allTextContents()
   await page.goto(origin+'/workspace/sales')
   await page.getByText('Maple Trading',{exact:true}).filter({visible:true}).first().waitFor({timeout:8500})
   row.history=true
   assert.equal(row.payroll,tier==='business')
   assert.equal(row.team,tier!=='free')
   assert.equal(row.multi,['pro','business'].includes(tier))
   assert.equal(row.invite,tier!=='free')
   assert.equal(row.seats,tier==='business'?25:0)
  })
 }
}
