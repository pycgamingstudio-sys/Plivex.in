import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
export async function invoice(page,origin,result,currency,repeat=false){
 const id=result.id+(repeat?'-second':'')
 const email='repeat-'+result.id.toLowerCase()+'@example.test'
 result.stage='open invoice'
 if((process.env.QA_INDIA||result.id==='IN-01')&&!repeat){
   assert.equal(process.env.PGDATABASE,'plivex_migration_replay')
   assert.equal(result.id,'IN-01')
   result.stage='create saved customer'

   await page.goto(origin+'/client-database')
   await page.getByRole('button',{name:/Add client/i}).filter({visible:true}).first().click()
   const form=page.locator('form').filter({has:page.locator('#crm-client-dialog-title')})
   await form.locator('input').first().fill('Maple Trading')
   await form.locator('input').nth(2).fill(email)
   await form.getByRole('button',{name:'Save client'}).click()
   await page.getByText('Maple Trading',{exact:true}).first().waitFor()
 }
 const field=name=>page.getByTestId(name)
 const get=text=>page.getByRole('checkbox',{name:text})
 page.on('response',async r=>{
   if(r.url().endsWith('/save-invoice')&&r.status()>=400)console.log('REPEAT FAILURE',result.id,(await r.json()).error?.slice(0,180))
   const path=new URL(r.url()).pathname
   if(path.endsWith('/save-invoice')||path.endsWith('/global-invoices'))result.invoiceHttp=r.status()
   if(path.endsWith('/workspace_invoice_templates'))result.templateHttp=r.status()
   if(r.status()>=400&&result.errors.length<12&&!result.errors.some(x=>x[0]===path))result.errors.push([path.slice(0,68),r.status()])
 })
 result.stage='business address'
 if(!repeat)await page.goto(origin+'/business-profile')
 const address='18 Sample Road, Test District '+result.id
 if(!repeat){
 const saved=page.waitForResponse(res=>res.url().includes('/functions/v1/workspace-records') && res.request().postData()?.includes(address),{timeout:10000}).catch(()=>null)
 await page.getByPlaceholder('Registered business address').fill(address)
 const response=await saved
 result.addressSaved=response?.ok()||false
 }
 result.stage='open invoice'
 if(!repeat)await page.goto(origin+'/invoice-builder')
 else {
   await field('button-mobile-menu').click()
   await field('button-new-invoice-mobile').click()
   await page.getByRole('button',{name:'Replace draft'}).click({timeout:2200}).catch(()=>{})
 }
 await field('input-business-name').fill('Orchid Supplies '+result.id)
 await field('input-business-address').fill(address)
 await field('input-client-name').fill('Maple Trading')
 if(process.env.QA_REPEAT)await field('input-client-email').fill(email)
 await field('input-invoice-number').fill('QA-'+id)
 await field('input-issue-date').fill('2026-12-14')
 await field('input-due-date').fill('2026-12-28')
 const catalog=page.getByRole('button',{name:'Choose saved product or service for line 1'})
 await catalog.click()
 const dialog=page.getByRole('dialog',{name:'Saved products and services'})
 const search=dialog.getByLabel('Search catalogue')
 await search.fill('Missing catalogue entry')
 await dialog.getByText(/No matches/).waitFor()
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await dialog.getByRole('button',{name:'Enter item manually'}).click()
 const manual=page.getByPlaceholder(/Product or service description|Item name .*type to search HSN/).first()
 await manual.fill(repeat?'Banana':'Office Paper')
 if(!repeat){
  await catalog.click()
  await search.fill('PAPER-'+result.id)
  await dialog.getByRole('button',{name:/Office Paper/}).click()
  assert.equal(await manual.inputValue(),'Office Paper')
  assert.equal(Number(await page.getByTestId(/^input-item-rate-/).inputValue()),125)
  result.catalogSelected=true
 }
 await page.getByTestId(/^input-item-quantity-/).fill(repeat?'20':'2')
 await page.getByTestId(/^input-item-rate-/).fill(repeat?'500':'125')
 result.stage='commercial mode'
 const select=page.locator('select').filter({has:page.locator('option[value=no_tax]')})
 result.stage='choose tax mode'
 await select.selectOption('no_tax')
 if(process.env.QA_FX){
   result.stage='foreign currency'
   const target=currency==='USD'?'EUR':'USD'
   await page.getByTestId('select-currency').selectOption(target,{timeout:9000})
   await page.getByTestId('invoice-fx-rate').fill('2')
   await page.getByRole('button',{name:'Apply conversion',exact:true}).click()
   assert.equal(Number(await page.getByTestId(/^input-item-rate-/).inputValue()),62.5)
   await page.getByTestId(/^input-item-rate-/).fill('125')
   currency=target
 }
 const confirm=get(/I confirm I am not required to charge/)
 result.stage='confirm commercial sale'
 await confirm.check()
 result.confirmedSale=await confirm.isChecked()
 const meter=()=>execFileSync('psql',['-X','-Atc',"select public.plivex_plans_v2_enabled(),coalesce(sum(used),0) from plivex_billing.meters where resource='documents' and workspace_id in (select workspace_id from public.workspace_settings where country_code='"+result.id.slice(0,2)+"')"],{encoding:'utf8'}).trim()
 result.meter??=[]
 result.meter.push(meter())
 result.stage='download'
 let posts=0
 const count=req=>{if(req.method()==='POST'&&req.url().endsWith('/save-invoice'))posts++}
 page.on('request',count)
 const wait=page.waitForEvent('download',{timeout:14000}).catch(()=>null)
 await field('button-download-topbar').click()
 const file=await wait
 if(!file){
  const messages=await page.getByText(/could not|not saved|failed|retry|required|workspace is|unable to|invalid|unavailable|please enter/i).allTextContents()
  result.messages=messages.map(x=>x.slice(0,115)).slice(-4)
  await page.screenshot({path:'qa-results/'+id+'-builder.png',fullPage:true})
  return
 }
 if(process.env.QA_REDOWNLOAD){
  result.meter.push(meter())
  result.stage='redownload'
  const again=page.waitForEvent('download',{timeout:16000})
  await field('button-download-topbar').click()
  const second=await again
  await second.saveAs('qa-results/'+id+'-again.pdf')
  result.meter.push(meter())
  result[id+'-requests']=posts
  assert.equal(second.suggestedFilename(),file.suggestedFilename())
  assert.equal(posts,1,'unexpected invoice saves')
  page.off('request',count)
 }
 result.stage='inspect PDF'
 const pdf='qa-results/'+id+'.pdf'
 await file.saveAs(pdf)
 result.issuedFile=file.suggestedFilename()
 const data=readFileSync(pdf)
 assert.equal(data.subarray(0,5).toString(),'%PDF-')
 result.sha256=createHash('sha256').update(data).digest('hex')
 const exec=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']})
 if(repeat)result.links=exec('psql',['-X','-Atc',"select count(*),count(distinct i.client_id),count(distinct i.number),count(distinct i.issue_request_key) from public.invoices i join public.clients c on i.client_id=c.id and i.workspace_id=c.workspace_id where lower(c.email)='"+email+"' and not i.is_draft"]).trim()
 const info=exec('pdfinfo',[pdf])
 result.pages=Number(info.match(/Pages:\s+(\d+)/)?.[1])
 result.a4=info.includes('A4')
 exec('pdftoppm',['-f','1','-singlefile','-scale-to','2200','-png',pdf,'qa-results/'+id])
 const ocr=exec('tesseract',['qa-results/'+id+'.png','stdout','--psm','6'])
 result.footerCount=(ocr.match(/Made with Plivex/gi)||[]).length
 assert(result.footerCount<=1,'Duplicate footer')
 result.content={customer:/Maple Trading/i.test(ocr),item:repeat?/Banana/i.test(ocr):/Office Paper/i.test(ocr),amount:repeat?/10[,. ]?000[.,]00/.test(ocr):/250[.,]00/.test(ocr),draft:/\bDRAFT\b/i.test(ocr),tier:/Plivex (Plus|Pro|Business|Enterprise)\b/i.test(ocr)}
 result.expectedCurrency=currency
 result.currencyLabel=ocr.includes(currency)
 result.amountWords=ocr.match(/Two Hundred Fifty [a-z]+ Only/i)?.[0]
 result.pdfTotalFound=result.content.amount
 result.stage=result.content.customer&&result.content.item&&result.content.amount&&!result.content.draft&&!result.content.tier&&result.a4&&result.pages===1?'pdf checked':'manual PDF review'
}
