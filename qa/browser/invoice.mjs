import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
export async function invoice(page,origin,result,currency){
 const id=result.id
 result.stage='open invoice'
 const field=name=>page.getByTestId(name)
 const get=text=>page.getByRole('checkbox',{name:text})
 page.on('response',r=>{
   const path=new URL(r.url()).pathname
   if(path.endsWith('/save-invoice')||path.endsWith('/global-invoices'))result.invoiceHttp=r.status()
   if(path.endsWith('/workspace_invoice_templates'))result.templateHttp=r.status()
   if(r.status()>=400&&result.errors.length<12&&!result.errors.some(x=>x[0]===path))result.errors.push([path.slice(0,68),r.status()])
 })
 result.stage='business address'
 await page.goto(origin+'/business-profile')
 const address='18 Sample Road, Test District '+id
 const saved=page.waitForResponse(res=>res.url().includes('/functions/v1/workspace-records') && res.request().postData()?.includes(address),{timeout:10000}).catch(()=>null)
 await page.getByPlaceholder('Registered business address').fill(address)
 const response=await saved
 result.addressSaved=response?.ok()||false
 result.stage='open invoice'
 await page.goto(origin+'/invoice-builder')
 await field('input-business-name').fill('Orchid Supplies '+id)
 await field('input-business-address').fill(address)
 await field('input-client-name').fill('Maple Trading')
 await field('input-invoice-number').fill('QA-'+id)
 await field('input-issue-date').fill('2026-12-14')
 await field('input-due-date').fill('2026-12-28')
 const catalog=page.getByLabel('Choose saved product or service for line 1')
 if(result.opening==='pass' && await catalog.locator('option').filter({hasText:'Office Paper'}).count()){
   await catalog.selectOption(await catalog.locator('option').filter({hasText:'Office Paper'}).first().getAttribute('value'))
   result.catalogSelected=true
 }else await page.getByPlaceholder(/Product or service description|Item name .*type to search HSN/).fill('Office Paper')
 await page.getByTestId(/^input-item-quantity-/).fill('2')
 await page.getByTestId(/^input-item-rate-/).fill('125')
 result.stage='commercial mode'
 const select=page.locator('select').filter({has:page.locator('option[value=no_tax]')})
 result.stage='choose tax mode'
 await select.selectOption('no_tax')
 const confirm=get(/I confirm I am not required to charge/)
 result.stage='confirm commercial sale'
 await confirm.check()
 result.confirmedSale=await confirm.isChecked()
 result.stage='download'
 const wait=page.waitForEvent('download',{timeout:28000}).catch(()=>null)
 await field('button-download-topbar').click()
 const file=await wait
 if(!file){
  const messages=await page.getByText(/could not|not saved|failed|retry|required|workspace is|unable to|invalid|unavailable|please enter/i).allTextContents()
  result.messages=messages.map(x=>x.slice(0,115)).slice(-4)
  await page.screenshot({path:'qa-results/'+id+'-builder.png',fullPage:true})
  return
 }
 result.stage='inspect PDF'
 const pdf='qa-results/'+id+'.pdf'
 await file.saveAs(pdf)
 result.issuedFile=file.suggestedFilename()
 const data=readFileSync(pdf)
 assert.equal(data.subarray(0,5).toString(),'%PDF-')
 result.sha256=createHash('sha256').update(data).digest('hex')
 const exec=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']})
 const info=exec('pdfinfo',[pdf])
 result.pages=Number(info.match(/Pages:\s+(\d+)/)?.[1])
 result.a4=info.includes('A4')
 exec('pdftoppm',['-f','1','-singlefile','-scale-to','2200','-png',pdf,'qa-results/'+id])
 const ocr=exec('tesseract',['qa-results/'+id+'.png','stdout','--psm','6'])
 result.footerCount=(ocr.match(/Made with Plivex/gi)||[]).length
 assert(result.footerCount<=1,'Duplicate footer')
 result.content={customer:/Maple Trading/i.test(ocr),item:/Office Paper/i.test(ocr),amount:/250[.,]00/.test(ocr),draft:/\bDRAFT\b/i.test(ocr),tier:/Plivex (Plus|Pro|Business|Enterprise)\b/i.test(ocr)}
 result.expectedCurrency=currency
 result.currencyLabel=ocr.includes(currency)
 result.amountWords=ocr.match(/Two Hundred Fifty [a-z]+ Only/i)?.[0]
 result.pdfTotalFound=result.content.amount
 result.stage=result.content.customer&&result.content.item&&result.content.amount&&!result.content.draft&&!result.content.tier&&result.a4&&result.pages===1?'pdf checked':'manual PDF review'
}
