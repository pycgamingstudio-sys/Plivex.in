import {apps} from './apps.mjs'
import {hrFlows} from './hr.mjs'
import {readPlans} from './access.mjs'
import {payroll,extended} from './extended.mjs'
import {customerWork} from './customer-work.mjs'
import {finance,tds} from './finance.mjs'
import {books} from './money.mjs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'

const button=(page,name)=>page.getByRole('button',{name,exact:true}).filter({visible:true}).first()
const visible=(page,name)=>page.getByText(name,{exact:true}).filter({visible:true}).first()
const action=async(page,name)=>button(page,name).click({timeout:5500})
const role=page=>page.getByRole('dialog').filter({visible:true}).last()
const number=m=>String(m).padStart(2,'0')
const check=async(p,r,key,test)=>{
 try{r[key]=await test()??'pass'}
 catch(e){
  r[key]='failed'
  r[key+'Alert']=(await p.getByRole('alert').allTextContents().catch(()=>[])).join(' ').slice(0,180)
  if(['notice','privateChat','approval','privacy','assignment','leave','attendance','contract'].includes(key))r[key+'Action']=e.message.split('\n').filter(x=>x.includes('waiting for')||x.includes('intercepts pointer')).slice(-2).map(x=>x.trim().slice(0,130))
  const step=e.message.split('\n')[0].slice(0,115)
  const labels=(await p.getByRole('heading').allTextContents().catch(()=>[])).slice(-4)
  console.log('ISSUE',r.id,key,step,JSON.stringify(labels).slice(0,175))
  await p.screenshot({path:'qa-results/'+r.id+'-'+key+'.png',fullPage:true}).catch(()=>{})
 }
}
function writeResult(p,text){
 return p.waitForResponse(res=>res.url().includes('/functions/v1/')&&res.request().postData()?.includes(text),{timeout:6000}).catch(()=>null)
}
export async function quantity(p,o){
 await p.goto(o+'/workspace/stock')
 const row=p.getByRole('row').filter({hasText:'Office Paper'}).filter({visible:true}).first()
 await row.waitFor({timeout:7000})
 const cells=await row.getByRole('cell').allInnerTexts()
 return Number(cells.find(s=>/^\d+\s+/.test(s.trim()))?.trim().split(/\s+/)[0])
}
export async function setupTrade(p,o,r){
 await check(p,r,'opening',async()=>{
  await p.goto(o+'/workspace/stock')
  await action(p,'Add product')
  const d=role(p)
  await d.getByPlaceholder('Product name').fill('Office Paper')
  await d.getByPlaceholder('SKU-001').fill('PAPER-'+r.id)
  await d.getByLabel('Quantity',{exact:true}).fill('10')
  await d.getByLabel(/^Price/).fill('125')
  await d.getByLabel(/^Low-stock/).fill('3')
  const saved=writeResult(p,'PAPER-'+r.id)
  await action(d,'Save product')
  r.stockWrite=(await saved)?.status()
  r.initialQuantity=await quantity(p,o)
  assert.equal(r.initialQuantity,10)
  if(process.env.QA_REPEAT){
   const filter=p.getByPlaceholder('Search products…').filter({visible:true}).first()
   await filter.fill('NotHere-12345')
   await p.getByText(/No products match your search/).first().waitFor({timeout:5000})
   await action(p,'Reset')
   await p.getByText('Office Paper',{exact:true}).first().waitFor()
   r.reset='pass'
  }
 })
 await check(p,r,'purchases',async()=>{
  await p.goto(o+'/workspace/purchase')
  r.purchasesSaved=0
  for(let i=1;i<=(process.env.QA_REPEAT?1:12);i++){
   const vendor='Cedar '+number(i)
   await action(p,'Record purchase')
   const d=role(p)
   await d.getByPlaceholder('Vendor / supplier').fill(vendor)
   await d.getByPlaceholder('0.00').fill(String(20+i))
   await d.locator('input[type=date]').fill('2026-'+number(i)+'-05')
   const save=writeResult(p,vendor)
   await action(d,'Save purchase')
   const res=await save
   assert(res?.ok(),'Purchase '+i+' HTTP '+res?.status())
   r.purchasesSaved++
  }
 })
}
async function download(p,label,file){
 const trigger=label==='Export CSV'?p.getByRole('button',{name:/Export CSV$/}):button(p,label)
 await trigger.waitFor({timeout:5000})
 assert(await trigger.isEnabled(),label+' disabled')
 const wait=p.waitForEvent('download',{timeout:6000}).catch(()=>null)
 await trigger.click()
 const dl=await wait
 assert(dl,label+' did not download')
 const path='qa-results/'+file
 await dl.saveAs(path)
 return readFileSync(path,'utf8').replace(/^\uFEFF/,'').trim()
}
export async function reports(p,o,r,currency,confirmation){
 if(process.env.QA_FOCUS){
   if(!process.env.QA_PAY)await finance(p,o,r,check,download,action,button)
   await people(p,o,r,confirmation)
   return
 }
 await check(p,r,'closing',async()=>{
  r.closingQuantity=await quantity(p,o)
  assert.equal(r.closingQuantity,8)
 })
 await check(p,r,'salesHistory',async()=>{
   const started=Date.now()
   await p.goto(o+'/workspace/sales')
   await visible(p,'Maple Trading').waitFor({timeout:18000})
   r.salesReadyMs=Date.now()-started
   assert.match(await p.locator('body').innerText(),/250([.,]00)?\b/)
 })
 if(process.env.QA_REPORTS_ONLY||process.env.QA_PHASE60){
  await check(p,r,'booksCsv',async()=>{
   assert.equal(process.env.PGDATABASE,'plivex_migration_replay')
   for(const script of ['qa-seat','qa-tier']){
    execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-v','qa_level=pro','-v','qa_email=shop-'+r.id.toLowerCase()+'@example.test','-f','qa/browser/sql/'+script+'.sql'])
   }
   await p.goto(o+'/workspace/reports')
   await p.getByRole('heading',{name:'Export your books'}).waitFor()
   console.log('BOOK_ACTION',r.id,await p.getByRole('button').filter({hasText:/CSV/i}).allTextContents())
   const csv=await download(p,'Export CSV',r.id+'-books.csv')
   assert.equal(await p.getByRole('heading',{name:'GSTR-1 preparation'}).count(),Number(currency==='INR'))
   const [header,...rows]=csv.split(/\r?\n/)
   assert.equal(header,'Type,Date,Party,Amount,Currency,Status')
   assert.equal(rows.filter(x=>x.startsWith('"Sale"')&&x.includes('Maple Trading')).length,1)
   assert.equal(rows.filter(x=>x.startsWith('"Expense"')).length,12)
   assert(rows.every(x=>x.includes('"'+currency+'"')))
   await p.screenshot({path:'qa-results/'+r.id+'-report.png',fullPage:true})
  })
  if(process.env.QA_REPORTS_ONLY)return
 }
 await p.goto(o+'/workspace/reports')
 const metric=p.getByRole('combobox',{name:/Metric/})
 for(const key of ['revenue','expenses','operating_difference']){
  await check(p,r,key,async()=>{
    await metric.selectOption(key,{timeout:16000})
    const text=await download(p,'Export custom report',r.id+'-'+key+'.csv')
    const [header,...lines]=text.split(/\r?\n/)
    assert.equal(header,'label,amount,records,currency')
    const expected=key==='revenue'?1:12
    assert.equal(lines.length,expected)
    const months=new Set()
    for(const line of lines){
     const [label,value,records,code]=line.split(',').map(x=>x.replaceAll('"',''))
     assert.match(label,/^2026-(0[1-9]|1[012])$/)
     const m=Number(label.slice(-2))
     months.add(m)
     const sales=m===12?250:0,expenses=20+m
     assert.equal(Number(value),key==='revenue'?sales:key==='expenses'?expenses:sales-expenses)
     assert.equal(code,currency)
     assert.equal(Number(records),key==='operating_difference'&&m===12?2:1)
    }
    assert.equal(months.size,expected)
    assert(months.has(12))
  })
 }
 await check(p,r,'forecast',async()=>{
   const csv=await download(p,'Export forecast',r.id+'-forecast.csv')
   const [header,...months]=csv.split(/\r?\n/)
   assert.equal(header,'key,label,expectedInflows,projectedExpenses,receivableCount,netCashflow,currency')
   assert.equal(months.length,3)
   for(const [index,line] of months.entries()){
     const [key,label,...values]=line.replaceAll('"','').split(',')
     assert.equal(key,['2026-12','2027-01','2027-02'][index])
     assert.deepEqual(values,[index?'0':'250','30',index?'0':'1',index?'-30':'220',currency])
   }
 })
 await check(p,r,'tax',async()=>{
   await p.goto(o+'/tax-summary')
   const heading=p.getByRole('heading',{name:/summary/i}).first()
   await heading.waitFor({timeout:6500})
   r.taxTitle=await heading.innerText()
   await p.screenshot({path:'qa-results/'+r.id+'-summary.png',fullPage:true})
   if(currency!=='INR')return 'summary opened'
   const input=p.getByPlaceholder('07AAAAA0000A1Z5')
   if(!await input.isVisible())return 'no JSON control'
   await input.fill('07AAAAA0000A1Z'+checksum('07AAAAA0000A1Z'))
   await p.getByPlaceholder('102026').fill('122026')
   const file=p.waitForEvent('download',{timeout:4500}).catch(()=>null)
   await action(p,'Export GSTR-1 JSON')
   const dl=await file
   if(!dl){
     const warning=await p.getByRole('alert').allTextContents()
     await p.screenshot({path:'qa-results/IN-export.png',fullPage:true})
     r.taxWarning=warning.join(' ').slice(0,180)
     assert.match(r.taxWarning,/customer state\/place of supply is missing/)
     return 'missing place of supply rejected'
   }
   const path='qa-results/IN-commercial-only.json'
   await dl.saveAs(path)
   const data=JSON.parse(readFileSync(path,'utf8'))
   assert.equal(data.fp,'122026')
   assert.equal(data.b2b.length+data.b2cl.length+data.b2cs.length,0)
   return 'no taxable rows'
 })
 if(currency==='INR')await check(p,r,'emptyPeriod',async()=>{
   await p.getByPlaceholder('102026').fill('102026')
   const data=JSON.parse(await download(p,'Export GSTR-1 JSON','IN-empty.json'))
   assert.equal(data.fp,'102026')
   assert.equal(data.b2b.length+data.b2cl.length+data.b2cs.length,0)
 })
 if(currency==='INR')await check(p,r,'indiaB2B',()=>indiaSale(p,o,r))
 await check(p,r,'books',()=>books(p,o,r))
 await finance(p,o,r,check,download,action,button)
 await people(p,o,r,confirmation)
 writeFileSync('qa-results/'+r.id+'-checks.json',JSON.stringify(r,null,2))
}
function checksum(value){
 const chars='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
 const total=[...value].reduce((s,ch,i)=>{const n=chars.indexOf(ch)*(1+i%2);return s+Math.floor(n/36)+n%36},0)
 return chars[(36-total%36)%36]
}

async function indiaSale(p,o,r){
 const seller='07AAAAA0000A1Z'+checksum('07AAAAA0000A1Z')
 const buyer='07BBBBB0000B1Z'+checksum('07BBBBB0000B1Z')
 const field=name=>p.getByTestId(name)
 await p.goto(o+'/business-profile')
 const gst=p.getByPlaceholder('22AAAAA0000A1Z5')
 await gst.waitFor()
 const saved=writeResult(p,seller)
 await gst.fill(seller)
 assert((await saved)?.ok(),'Seller GSTIN save failed')
 await p.goto(o+'/invoice-builder')
 await field('button-new-invoice-sidebar').filter({visible:true}).first().click({timeout:6500})
 const replace=p.getByRole('dialog').getByRole('button',{name:'Replace draft',exact:true})
 await replace.click({timeout:8000})
 await replace.waitFor({state:'hidden'})
 assert.equal(await field('input-invoice-number').inputValue(),'')
 assert.equal(await field('input-client-name').inputValue(),'')
 r.secondSaleFresh=true
 await field('input-business-name').fill('Orchid Supplies IN-01')
 await field('input-business-address').fill('18 Sample Road, Delhi')
 await field('input-gstin').fill(seller)
 await field('input-client-name').fill('Birch Store')
 await field('input-client-gstin').fill(buyer)
 await field('input-invoice-number').fill('QA-TAX-11')
 await field('input-issue-date').fill('2026-11-15')
 await field('input-due-date').fill('2026-11-25')
 await p.locator('select').filter({has:p.locator('option[value=no_tax]')}).selectOption('taxable')
 await p.getByPlaceholder(/Item name .*type to search HSN/).fill('Printer Paper')
 await field(/^input-item-quantity-/).fill('2')
 await field(/^input-item-rate-/).fill('125')
 await field(/^select-item-gst-/).selectOption('18')
 const dl=p.waitForEvent('download',{timeout:14000}).catch(()=>null)
 const save=p.waitForResponse(x=>x.url().endsWith('/save-invoice'),{timeout:12000}).catch(()=>null)
 await field('button-download-topbar').click()
 const file=await dl
 const res=await save
 r.gstHttp=res?.status()
 if(res&&!res.ok())r.gstError=String((await res.json()).error).slice(0,135)
 assert(file,'No GST PDF')
 await file.saveAs('qa-results/IN-tax.pdf')
 r.taxFile=true
 execFileSync('pdftoppm',['-singlefile','-scale-to','2300','-png','qa-results/IN-tax.pdf','qa-results/IN-tax'])
 const ocr=execFileSync('tesseract',['qa-results/IN-tax.png','stdout','--psm','6'],{encoding:'utf8'})
 r.taxPdfTotal=/295[.,]00/.test(ocr)
 r.taxPdfComponents=(ocr.match(/22[.,]50/g)||[]).length
 r.splitShown=r.taxPdfComponents===2||/22[.,]50\s+each/i.test(ocr)
 r.taxPdfCustomer=/Birch Store/i.test(ocr)
 r.taxFileName=file.suggestedFilename()
 assert(!r.taxFileName.includes('DRAFT'))
 await p.goto(o+'/tax-summary')
 await p.getByPlaceholder('07AAAAA0000A1Z5').fill(seller)
 await p.getByPlaceholder('102026').fill('112026')
 const data=JSON.parse(await download(p,'Export GSTR-1 JSON','IN-Nov.json'))
 assert(r.splitShown&&r.taxPdfTotal&&r.taxPdfCustomer,'GST PDF customer or total needs review')
 assert.equal(data.fp,'112026')
 assert.equal(data.gstin,seller)
 assert.equal(data.b2b.length,1)
 assert.equal(data.b2b[0].ctin,buyer)
 assert.equal(data.b2b[0].inv.length,1)
 const inv=data.b2b[0].inv[0]
 assert.equal(inv.pos,'07')
 assert.equal(inv.idt,'15-11-2026')
 r.exportBuyer=data.b2b[0].ctin
 r.exportInvoice=inv.inum
 assert(inv.inum)
 assert.equal(r.taxFileName,'Plivex_'+inv.inum.replace(/[^a-zA-Z0-9]+/g,'-')+'.pdf')
 assert.equal(inv.val,295)
 const d=inv.itms[0].itm_det
 assert.deepEqual([d.txval,d.rt,d.camt,d.samt],[250,18,22.5,22.5])
}
let arrived=0,release
const allReady=new Promise(resolve=>release=resolve)
async function people(p,o,r,confirmation){
 await check(p,r,'payroll',async()=>{
   await p.goto(o+'/workspace/payroll')
   const title=p.getByRole('heading',{name:/^Payroll · (Free 10-day demo|[A-Z]{2} · [A-Z]{3} · Beta)$/}).filter({visible:true}).first()
   await title.waitFor({state:'visible',timeout:15000})
   r.demoTitle=await title.innerText()
   await p.screenshot({path:'qa-results/'+r.id+'-payroll.png',fullPage:true})
   if(await p.getByRole('heading',{name:'Payroll · Free 10-day demo'}).count()){
     await p.getByRole('heading',{name:'Payslips',exact:true}).first().waitFor()
     return 'demo and payslips visible'
   }
   return (await p.getByText(/Available in Business/).count())?'Business gate':'opened'
 })
 if(++arrived===(process.env.QA_PAY?5:7))release()
 await Promise.race([allReady,new Promise(resolve=>setTimeout(resolve,50000).unref())])
 await check(p,r,'enterprise',async()=>{
  assert.equal(process.env.PGDATABASE,'plivex_migration_replay')
  assert(/^[A-Z]{2}-01$/.test(r.id))
  try{
   execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-f','qa/browser/sql/qa-seat.sql','-v','qa_email=shop-'+r.id.toLowerCase()+'@example.test'],{stdio:['ignore','ignore','pipe']})
  }catch(e){r.fixtureError=e.stderr.toString().split('\n')[0].slice(0,155);throw new Error('Isolated subscription setup failed')}
  const access=p.waitForResponse(x=>x.url().includes('/rpc/get_access_status'),{timeout:8000}).catch(()=>null)
  await p.reload()
  const status=await access
  if(status){
   const info=await status.json()
   r.tier=info.plan
   r.accessError=info.message?.slice(0,125)
   r.allowed=info.features?.payroll
  }
  assert.equal(r.tier,'enterprise')
  const welcome=p.getByRole('button',{name:/Let.s go/i}).first()
  if(await welcome.waitFor({timeout:2500}).then(()=>true,()=>false))await welcome.click()
 if(process.env.QA_FOCUS&&['IN-01','AE-01'].includes(r.id))return
 await check(p,r,'hr',async()=>{
   await p.goto(o+'/workspace/hr')
   const add=visible(p,'Add employee')
   r.staff=0
   const count=r.id==='IN-01'?100:Number(process.env.QA_STAFF||1)
   for(let n=1;n<=count+(count===100?1:0);n++){
   if(n%10===0)console.log('QA META roster',r.id,n-1)
   await add.waitFor({timeout:10000})
   if(!await add.evaluate(el=>el.parentElement.open))await add.press('Enter',{timeout:16000})
   const form=p.locator('form').filter({has:p.locator('input[name=employee_code]')})
   const name='Test Staff '+r.id+' '+String(n).padStart(3,'0')
   await form.getByLabel('Employee name').fill(name)
   await form.getByLabel('Employee code').fill('STAFF-'+n)
   await form.getByLabel('Job title').fill('Assistant')
   await form.getByLabel('Hire date').fill('2026-01-01')
   const saved=p.waitForResponse(x=>x.url().includes('/rpc/main_workspace_hr_lifecycle_command'),{timeout:8000}).catch(()=>null)
   await button(form,'Create employee profile').press('Enter',{timeout:16000})
   const res=await saved
   r.hrHttp=res?.status()
   if(res&&!res.ok())r.hrError=String((await res.json()).message).slice(0,120)
   if(n===101){
     assert(!res?.ok()&&r.hrError?.includes('PLAN_LIMIT_REACHED|employees|100|100'),'Seat 101 should hit the contract limit')
     r.blocked101=true
     break
   }
   assert(res?.ok(),'Employee profile rejected')
   assert.equal((await res.json()).ok,true)
   r.staff=n
   await p.getByRole('row').filter({hasText:name}).first().waitFor({timeout:9000})
   }
   await p.reload()
   await visible(p,'Employees in view').waitFor({timeout:7000})
   const rows=await p.getByRole('row').filter({hasText:'Test Staff '+r.id}).allInnerTexts()
   r.afterReload=new Set(rows.map(x=>x.match(/Test Staff [A-Z]{2}-01 (\d+)/)?.[1])).size
   assert.equal(r.afterReload,count)
   await p.screenshot({path:'qa-results/'+r.id+'-roster.png'})
 })

  assert.equal(r.hr,'pass')
  if(!process.env.QA_PAY)await hrFlows(p,o,r,check)
  await p.goto(o+'/workspace/payroll')
  await p.getByRole('heading',{name:/Employee payroll|Payroll · .*Beta/i}).first().waitFor({timeout:9500})
  await p.screenshot({path:'qa-results/'+r.id+'-enterprise.png',fullPage:true})
  if(r.id==='IN-01'){
    await visible(p,'Payroll setup').click()
    await visible(p,'Salary structure').click()
    const form=p.locator('form').filter({has:p.locator('[name=gross]')}).first()
    await form.locator('select').first().selectOption({index:1})
    await form.locator('[name=from]').fill('2026-01-01')
    for(const [key,value] of [['gross','50000'],['pf_base','15000'],['esi_base','0']])await form.locator('[name='+key+']').fill(value)
    await action(form,'Save salary structure')
    await visible(p,'Saved.').waitFor({timeout:6000})
    r.salary='saved'
  }else if(!r.id.startsWith('AE')){
    await visible(p,'New monthly run').click({timeout:6000})
    const form=p.locator('form').filter({has:p.locator('input[name=period]')}).first()
    await form.locator('[name=period]').fill('2026-11')
    for(const [name,index] of [['expense_account',1],['wages_account',1],['statutory_account',2]])await form.locator('[name='+name+']').selectOption({index},{timeout:3500})
    await action(form,'Create draft')
    await p.getByLabel(/Draft period/).first().waitFor({timeout:7000})
    r.payDraft='created'
    const pay=p.locator('form').filter({hasText:'Save for accountant review'})
    await pay.locator('[name=person]').selectOption({index:1})
    await pay.locator('[name=gross]').fill('5000')
    await pay.locator('[name=basis]').fill('Illustrative QA arithmetic 2026-11')
    for(const item of await pay.locator('input[name$="/amount"]').all())await item.fill('0')
    await pay.locator('input[name^="employer/"]').first().fill('125')
    await pay.locator('fieldset').first().locator('select').first().selectOption('rate')
    await pay.getByLabel('Assessable base').fill('5000')
    await pay.getByLabel('Rate %').fill('10')
    await action(pay,'Save for accountant review')
    await p.locator('summary').filter({hasText:'Awaiting accountant'}).first().click({timeout:6500})
    const totals=await p.getByText(/Gross 5000.*Deductions/).first().innerText({timeout:4800})
    r.payTotals=totals
    assert.match(totals,/Deductions 500(\.0+)? · Net 4500(\.0+)? · Employer contributions 125/)

  }
 })
 if(process.env.QA_FOCUS&&['IN-01','AE-01'].includes(r.id)){}else if(r.enterprise==='pass')await payroll(p,o,r,check)
 if(r.tier==='enterprise'&&(!process.env.QA_FOCUS||r.schedule==='pass'))await extended(p,o,r,check,confirmation)
 if(process.env.QA_PAY)return
 if(!process.env.QA_FOCUS&&r.id==='IN-01')await check(p,r,'tds',()=>tds(p,o,r,action,download))
 if(r.tier==='enterprise'){
  if(!process.env.QA_FOCUS)await customerWork(p,o,r,check)
  await check(p,r,'supportLifecycle',async()=>{
    await p.goto(o+'/workspace/support')
    const subject='Shipment question '+r.id,note='Dispatch date reviewed '+r.id
    const form=p.locator('form').filter({hasText:'Create ticket'})
    await form.locator('[name=subject]').fill(subject,{timeout:10000})
    await form.locator('[name=priority]').selectOption('high')
    await form.locator('[name=body]').fill('Please check the delivery date for this test order')
    await action(form,'Create ticket')
    await action(p,subject)
    await p.getByLabel('Internal note',{exact:true}).fill(note,{timeout:5500})
    await action(p,'Save internal note')
    await visible(p,note).waitFor({timeout:6000})
    await p.locator('section[aria-label="Ticket details"] select').filter({has:p.locator('option[value="resolved"]')}).first().selectOption('resolved')
    await p.getByText('Resolved',{exact:true}).filter({visible:true}).first().waitFor({timeout:6500})
    await p.reload()
    await p.getByRole('button',{name:subject,exact:true}).waitFor({timeout:9500})
    await action(p,subject)
    await visible(p,note).waitFor({timeout:6500})
    assert.equal(await p.locator('section[aria-label="Ticket details"] select').filter({has:p.locator('option[value="resolved"]')}).first().inputValue(),'resolved')
    await p.screenshot({path:'qa-results/'+r.id+'-ticket.png',fullPage:true})
  })
  if(process.env.QA_FOCUS)return
  if(r.id==='IN-01')await check(p,r,'india100',async()=>{
    const out=execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-f','qa/browser/sql/india100.sql'],{encoding:'utf8',stdio:['ignore','pipe','inherit']})
    assert.match(out,/ROLLBACK/)
  })

  await check(p,r,'campaignConsent',async()=>{
   const result=execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-f','qa/browser/sql/campaign.sql','-v','qa_email=shop-'+r.id.toLowerCase()+'@example.test'],{encoding:'utf8',stdio:['ignore','pipe','inherit']})
   assert.match(result,/ROLLBACK/)
  })
  if(r.id==='GB-01')await check(p,r,'legacyAudience',async()=>{
    assert.equal(process.env.PGDATABASE,'plivex_migration_replay')
    execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-c',"insert into public.workspace_marketing_audiences(id,workspace_id,country_code,name,company_filter,created_by) select gen_random_uuid(),p.workspace_id,'GB','Elm legacy','Elm Supplies',p.id from public.profiles p join auth.users u on u.id=p.id cross join generate_series(1,4) where u.email='shop-gb-01@example.test'"])
    await p.goto(o+'/workspace/campaigns')
    await p.getByText('Saved audiences (4)',{exact:true}).waitFor({timeout:10000})
    const select=p.getByRole('combobox',{name:'Audience',exact:true})
    const labels=await select.locator('option').filter({hasText:'Elm legacy'}).allTextContents()
    assert.equal(new Set(labels).size,4)
    const ref=labels[2].split('#').at(-1)
    await p.getByLabel('Search saved audiences').fill('#'+ref)
    const use=p.getByRole('button',{name:'Use this audience'})
    await use.click({timeout:5000})
    assert.equal((await select.inputValue()).slice(0,8),ref)
    await p.screenshot({path:'qa-results/GB-legacy.png',fullPage:true})
  })
  if(!process.env.QA_DEEP)await apps(p,o,r,check)
  if(!process.env.QA_DEEP)await readPlans(p,o,r,check)
 }
}
