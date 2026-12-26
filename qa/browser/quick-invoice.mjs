import assert from 'node:assert/strict'
export async function quickInvoice(page,result,currency){
 const size=page.viewportSize()
 await page.setViewportSize({width:360,height:800})
 try{
  result.stage='mobile quick create'
  await page.getByRole('button',{name:'Quick Create',exact:true}).first().click()
  await page.getByRole('button',{name:'Invoice',exact:true}).first().click()
  await page.waitForURL('**/invoice-builder')
  const check=async()=>{
   await page.getByTestId('input-business-name').waitFor({timeout:10000})
   await page.getByText('A4 · print-ready · '+currency,{exact:true}).waitFor({state:'attached',timeout:6000})
   assert.equal(await page.getByText(/Unsupported currency|couldn.t load this page/i).count(),0)
  }
  await check()
  result.quickInvoice='pass'
  await page.reload()
  await check()
  result.directReload='pass'
 }catch(error){
  result.unsupported=await page.getByText(/Unsupported currency/i).count()>0
  throw error
 }finally{await page.setViewportSize(size)}
}
