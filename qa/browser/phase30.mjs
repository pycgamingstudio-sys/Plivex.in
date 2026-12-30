import {quantity} from './trade.mjs'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
export async function phase30(p,o,r){
 const btn=name=>p.getByRole('button',{name,exact:true}).filter({visible:true}).first()
 const exec=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']})
 if(!process.env.QA_QUOTE){
 r.stage='edit issued invoice'
 await p.getByTestId(/^input-item-rate-/).fill('501')
 const edit=p.waitForEvent('download',{timeout:7500}).catch(()=>null)
 await p.getByTestId('button-download-topbar').click()
 const dl=await edit
 r.edit=dl?'downloaded':'blocked'
 if(dl)await dl.saveAs('qa-results/edit.pdf')
 r.afterEdit=exec('psql','-X','-Atc',"select count(*),sum(total) from public.invoices where not is_draft").trim()
 r.stage='stock check'
 await p.setViewportSize({width:1366,height:880})
 r.editMsg=(await p.getByText(/issued invoice|correction|could not|already|cannot change|immutable|not allowed/i).allTextContents()).map(x=>x.slice(0,110)).slice(-3)
 r.stockAfter=await quantity(p,o).catch(()=>-1)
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