import assert from 'node:assert/strict'
const file=(name,body)=>({name,mimeType:'text/csv',buffer:Buffer.from(body)})
export async function finance(p,o,r,check,download,action,button){
 if(r.id==='IN-01'){
  await p.goto(o+'/platform/finance/gst-compliance')
  await check(p,r,'period',async()=>{
   await p.getByLabel('Period start',{exact:true}).first().fill('2026-11-01',{timeout:7500})
   await p.getByLabel('Period end',{exact:true}).first().fill('2026-11-30')
  })
  if(r.period==='pass'){
   await check(p,r,'qrmp',async()=>{
    await p.getByText('QRMP calendar and monthly payments',{exact:true}).click()
    await p.getByLabel('Registered GSTIN',{exact:true}).first().fill('07AAAAA0000A1Z4')
    await p.getByLabel(/This registration is on QRMP/).check()
    const csv=await download(p,'Download QRMP calendar','qrmp.csv')
    assert.match(csv,/GSTR-3B/i)
    assert.match(csv,/GSTR-1/i)
    assert.match(csv,/2026-10/)
   })
   await check(p,r,'gstr1Review',async()=>{
    const csv=await download(p,'Prepare & export GSTR-1','review.csv')
    assert(csv.includes(r.exportInvoice)&&csv.includes('295')&&csv.includes('250')&&csv.includes('22.5'))
   })
   await check(p,r,'gstr2b',async()=>{
    const input=p.getByLabel('GSTR-2B statement file')
    const header='supplier_gstin,invoice_number,invoice_date,taxable_value,cgst,sgst,igst\n'
    await input.setInputFiles(file('nov.csv',header+'07BBBBB0000B1ZV,TEST-NOV,2026-11-05,25,3,3,0\n'))
    await action(p,'Preview statement')
    await action(p,'Import reviewed file')
    const match=p.getByLabel('Matching expense',{exact:true}).first()
    await match.waitFor({timeout:6500})
    const option=match.locator('option').filter({hasText:'Cedar 11'}).first()
    await match.selectOption(await option.getAttribute('value'))
    await p.getByLabel('ITC eligible').first().check()
    await action(p,'Save review')
    await button(p,'Save review').waitFor()
    await p.waitForFunction(()=>!document.querySelector('[aria-label="Matching expense"]')?.disabled)
    await p.reload()
    await p.getByLabel('Period start',{exact:true}).first().fill('2026-11-01')
    await p.getByLabel('Period end',{exact:true}).first().fill('2026-11-30')
    await match.waitFor({timeout:6000})
    assert(await p.getByLabel('ITC eligible').first().isChecked())
    assert.match(await match.locator('option:checked').innerText(),/Cedar 11/)
   })
   await check(p,r,'gstr3b',async()=>{
    const data=JSON.parse(await download(p,'Compute GSTR-3B worksheet','worksheet.json'))
    assert.deepEqual([Number(data.net_estimate.cgst),Number(data.net_estimate.sgst)],[19.5,19.5])
    r.outputTax=data.output_tax
    r.inputTax=data.eligible_itc
    assert.equal(Number(data.output_tax.cgst),22.5)
    assert.equal(Number(data.output_tax.sgst),22.5)
    assert.equal(Number(data.eligible_itc.cgst),3)
    assert.equal(Number(data.eligible_itc.sgst),3)
   })
   await check(p,r,'calendar',async()=>{
    await action(p,'Generate monthly GST calendar')
    await p.getByText('GST calendar generated.',{exact:true}).waitFor({timeout:5000})
   })
  }
 }
 await check(p,r,'bank',async()=>{
  await p.goto(o+'/platform/finance/bank-accounting')
  await p.getByPlaceholder('Bank name',{exact:true}).first().fill('Test Bank',{timeout:7500})
  await p.getByPlaceholder('Account name',{exact:true}).first().fill('Test Savings')
  await p.getByPlaceholder('Last 4 digits').fill('1234')
  const select=p.locator('select').filter({hasText:'Link chart-of-accounts asset'}).first()
  await select.selectOption({index:1},{timeout:4000})
  await action(p,'Add bank account')
  const account=p.locator('select').filter({hasText:'Select bank account for statement import'}).first()
  await account.selectOption({index:1},{timeout:6500})
  await p.getByLabel('Bank statement',{exact:true}).first().setInputFiles(file('sample.csv','Date,Description,Debit,Credit\n2026-11-01,Sale,,250\n2026-11-02,Expense,31,\n'))
  await p.getByText('CSV preview',{exact:true}).first().waitFor({timeout:5000})
  await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(x=>x.textContent.includes('Import & suggest matches')&&!x.disabled),null,{timeout:5000})
  await p.screenshot({path:'qa-results/'+r.id+'-bank.png',fullPage:true})
  r.bank='preview'
  await check(p,r,'bankGuards',async()=>{
   const submit=p.getByRole('button',{name:'Import & suggest matches'}).first()
   const dates=submit.locator('xpath=ancestor::form').locator('input[type=date]')
   await dates.nth(0).fill('2026-11-30')
   await dates.nth(1).fill('2026-11-01')
   await submit.click()
   await p.getByText('Statement start date must be on or before the end date.',{exact:true}).first().waitFor({timeout:5000})
   const input=p.getByLabel('Bank statement',{exact:true}).first()
   await input.setInputFiles(file('oversized.csv',Buffer.alloc(5242881,65)))
   await p.getByText('Statement file must be 5 MB or smaller.',{exact:true}).first().waitFor({timeout:5000})
   assert(await submit.isDisabled())
   await input.setInputFiles(file('corrected.csv','Date,Description,Debit,Credit\n2026-11-03,Replacement,,219\n'))
   await p.getByText('CSV preview',{exact:true}).first().waitFor({timeout:5000})
   assert(await submit.isEnabled())
  })
  return 'preview'
 })
}
export async function tds(p,o,r,action,download){
 await p.goto(o+'/platform/finance/gst-compliance')
 const form=p.locator('form').filter({hasText:'Create TDS deduction record'})
 await form.getByLabel('Deductee name').fill('Sample Contractor',{timeout:7500})
 await form.getByLabel('Deduction date').fill('2026-03-12')
 await form.getByLabel('Credit date').fill('2026-03-12')
 const welcome=p.getByRole('button',{name:/Let.s go/i}).first()
 if(await welcome.isVisible())await welcome.click()
 await form.locator('select').filter({hasText:'Select applicable section'}).selectOption('194C')
 await form.getByLabel('Statement form').selectOption('26Q')
 await form.getByLabel(/Gross amount/).fill('10000')
 await form.getByLabel(/TDS rate/).fill('2')
 await action(form,'Save TDS record')
 await p.getByText('TDS deduction record saved.',{exact:true}).waitFor({timeout:7500})
 const review=p.locator('form').filter({hasText:'Download review CSV'})
 await review.getByPlaceholder('2026-27').fill('2025-26')
 await review.locator('select').selectOption('Q4')
 const csv=await download(p,'Download review CSV','TDS.csv')
 assert(csv.includes('Sample Contractor')&&csv.includes('194C')&&csv.includes('10000')&&csv.includes('200'))
}
