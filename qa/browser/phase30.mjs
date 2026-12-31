import {quantity} from './trade.mjs'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
export async function phase30(p,o,r){
 const btn=name=>p.getByRole('button',{name,exact:true}).filter({visible:true}).first()
 const exec=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']})
 if(!process.env.QA_QUOTE){
 r.stage='edit issued invoice'
 await p.getByTestId(/^input-item-rate-/).fill('501')
 const pdfButton=p.getByTestId('button-download-topbar')
 const rows=()=>exec('psql','-X','-Atc',"select count(*),count(distinct number),count(distinct client_id),sum(total)::int,count(*) filter(where total=10000) from public.invoices where not is_draft").trim()
 const noTax=p.getByRole('checkbox',{name:/I confirm I am not required to charge/})
 r.taxCleared=!await noTax.isChecked()
 await pdfButton.click()
 r.stage='cancel draft copy'
 await btn('Cancel').click()
 r.cancelled=rows()
 await pdfButton.click()
 r.stage='new draft'
 await btn('Create new draft').click()
 r.draftCount=rows()
 await noTax.check()
 r.stage='new PDF'
 const [dl]=await Promise.all([p.waitForEvent('download',{timeout:20000}),pdfButton.click()])
 await dl.saveAs('qa-results/edit.pdf')
 r.newNumber=dl.suggestedFilename()!==r.issuedFile
 r.afterEdit=rows()
 const info=exec('pdfinfo','qa-results/edit.pdf')
 exec('pdftoppm','-f','1','-singlefile','-scale-to','2200','-png','qa-results/edit.pdf','qa-results/edit')
 const ocr=exec('tesseract','qa-results/edit.png','stdout','--psm','6')
 r.newContent=/Banana/i.test(ocr)&&/10[,. ]?020/.test(ocr)&&info.includes('A4')&&/Pages:\s+1\b/.test(info)
 r.editOk=r.taxCleared&&r.cancelled==='2|2|1|10250|1'&&r.draftCount===r.cancelled&&r.afterEdit==='3|3|1|20270|1'&&r.newNumber&&r.newContent
 console.log('EDIT_RESULT',r.taxCleared,r.cancelled,r.draftCount,r.afterEdit,r.newNumber,r.newContent)
 r.meterAfter=exec('psql','-X','-Atc',"select sum(used) from plivex_billing.meters where resource='documents'").trim()
 r.numbers=exec('psql','-X','-Atc',"select string_agg(number,',' order by created_at) from public.invoices where not is_draft").trim()
 console.log('PLAN_EVIDENCE',r.meter.join(','),r.meterAfter,r.numbers)
 r.stage='stock check'
 await p.setViewportSize({width:1366,height:880})
 r.editMsg=(await p.getByText(/issued invoice|correction|could not|already|cannot change|immutable|not allowed/i).allTextContents()).map(x=>x.slice(0,110)).slice(-3)
 r.stockAfter=await quantity(p,o).catch(()=>-1)
 }
 if(process.env.QA_EDIT){
  const counts=[]
  for(const [path,name] of [['workspace/sales','Download invoice PDF'],['invoice-history','Download old invoice PDF']]){
   r.stage='meter '+path
   await p.goto(o+'/'+path)
   const [d]=await Promise.all([p.waitForEvent('download',{timeout:18000}),btn(name).click({timeout:12000})])
   const file='qa-results/export'+counts.length+'.pdf'
   await d.saveAs(file)
   if(!exec('pdfinfo',file).includes('A4'))throw Error('Expected A4')
   counts.push(exec('psql','-X','-Atc',"select sum(used) from plivex_billing.meters where resource='documents'").trim())
   console.log('EXPORT_RESULT',path,counts.at(-1),r.stockAfter)
  }
  r.editOk=r.editOk&&counts.join(',')==='6,7'&&r.meter.join(',')==='t|0,t|1,t|2,t|2,t|3,t|4'&&r.meterAfter==='5'&&r.stockAfter===8
  return
 }
 r.stage='quotation form'
 await p.setViewportSize({width:1366,height:880})
 await p.goto(o+'/workspace/sales')
 await p.getByRole('heading',{name:'Sales',exact:true}).first().waitFor()
 await btn('Quotations').click()
 await btn('New quotation').click()
 await p.getByPlaceholder('Client name',{exact:true}).fill('Pine Trading')
 await p.getByPlaceholder('Description',{exact:true}).fill('Paper')
 await p.getByLabel('Quotation line quantity',{exact:true}).fill('3')
 await p.getByPlaceholder('Rate',{exact:true}).fill('100')
 await btn('Commercial · No tax').click()
 await p.getByText(/^Advanced details/).first().click()
 await p.getByPlaceholder('Optional note for the client').fill('Delivery on Tuesday')
 r.stage='save quotation'
 const response=p.waitForResponse(x=>x.url().includes('/workspace-records')&&x.request().postData()?.includes('Pine Trading'),{timeout:10000}).catch(()=>null)
 await btn('Save quotation').click()
 const res=await response
 console.log('QUOTE_WRITE',res?.status(),(await res?.json().catch(()=>({})))?.error?.slice(0,150))
 await p.screenshot({path:'qa-results/after-save.png'})
 console.log('AFTER_SAVE', (await p.locator('body').innerText()).slice(-340))
 r.stage='first quote render'
 await p.getByText('Pine Trading',{exact:true}).filter({visible:true}).first().waitFor()
 r.stage='reload saved quote'
 await p.reload()
 await btn('Quotations').click()
 r.stage='quote after reload'
 await p.getByText('Pine Trading',{exact:true}).filter({visible:true}).first().waitFor()
 r.noteSaved=exec('psql','-X','-Atc',"select count(*) from public.quotations where client_name='Pine Trading' and notes='Delivery on Tuesday'").trim()==='1'
 r.stage='quote PDF'
 const b=btn('Download quotation PDF')
 if(!await b.isVisible()&&await btn('Expand').isVisible())await btn('Expand').click()
 const [q]=await Promise.all([p.waitForEvent('download',{timeout:14000}),b.click()])
 const pdf='qa-results/quote.pdf'
 await q.saveAs(pdf)
 const info=exec('pdfinfo',pdf)
 exec('pdftoppm','-f','1','-singlefile','-scale-to','2200','-png',pdf,'qa-results/quote')
 const ocr=exec('tesseract','qa-results/quote.png','stdout','--psm','6')
 r.quote={pdf:readFileSync(pdf).subarray(0,5).toString()==='%PDF-',a4:info.includes('A4'),name:/Pine Trading/i.test(ocr),item:/Paper/i.test(ocr),amount:/300/.test(ocr)}
 r.quoteOk=r.noteSaved&&Object.values(r.quote).every(Boolean)
 r.stage='phase30 completed'
}