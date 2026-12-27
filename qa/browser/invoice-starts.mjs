import assert from 'node:assert/strict'

export async function verifyInvoiceStarts(p,o,r,check){
 const size=p.viewportSize()
 const name='Elm Retail '+r.id
 const input=k=>p.getByTestId('input-'+k)
 const rate=p.getByTestId(/^input-item-rate-/).first()
 const button=name=>p.getByRole('button',{name,exact:true}).filter({visible:true}).first()
 const choice=async label=>{
   const dialog=p.getByRole('dialog').filter({hasText:'Start a new invoice?'})
   await dialog.getByRole('button',{name:label,exact:true}).click()
   await dialog.waitFor({state:'hidden'})
   await input('client-name').waitFor()
 }
 const selectCustomer=async()=>{
   await p.goto(o+'/workspace/crm')
   await p.getByPlaceholder('Search clients…').first().fill('Elm')
   const card=p.locator('article').filter({hasText:name}).filter({visible:true}).first()
   await card.getByRole('button',{name:'Create invoice',exact:true}).click()
   await p.waitForURL('**/invoice-builder')
 }
 try{
  await p.setViewportSize({width:360,height:800})
  await check(p,r,'keepDraft',async()=>{
   await p.goto(o+'/invoice-builder')
   await input('client-name').fill('Other customer')
   await rate.fill('187')
   await p.reload()
   assert.equal(await rate.inputValue(),'187')
   await selectCustomer()
   await choice('Keep draft')
   assert.equal(await input('client-name').inputValue(),'Other customer')
   assert.equal(await rate.inputValue(),'187')
  })
  await check(p,r,'clientInvoice',async()=>{
   await selectCustomer()
   await choice('Replace draft')
   for(let i=0;i<2;i++){
    if(i)await p.reload()
    assert.equal(await input('client-name').inputValue(),name)
    assert.equal(await input('client-company').inputValue(),'Elm Supplies')
    assert.equal(await rate.inputValue(),'')
    assert.equal(await input('invoice-number').inputValue(),'')
   }
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=361))
  })
  await check(p,r,'salesNewInvoice',async()=>{
   await p.goto(o+'/workspace/sales')
   await button('New invoice').click()
   await choice('Replace draft')
   assert.equal(await input('client-name').inputValue(),'')
   assert.equal(await input('client-company').inputValue(),'')
   assert.equal(await rate.inputValue(),'')
   assert.equal(await input('invoice-number').inputValue(),'')
  })
 }finally{await p.setViewportSize(size)}
}
