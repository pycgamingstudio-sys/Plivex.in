import assert from 'node:assert/strict'
export async function books(p,o,r){
 await p.goto(o+'/workspace/books')
 const btn=name=>p.getByRole('button',{name,exact:true}).filter({visible:true}).first()
 await btn('New journal').click({timeout:8500})
 const form=p.locator('form').filter({has:p.getByPlaceholder('e.g. Opening capital introduced')})
 const accounts=form.locator('select')
 await accounts.first().locator('option').nth(1).waitFor({state:'attached',timeout:6000})
 const labels=await accounts.first().locator('option').allTextContents()
 r.accounts=labels.slice(0,20)
 const cash=labels.findIndex(x=>/cash|bank/i.test(x)),sales=labels.findIndex(x=>/sales|revenue|service income/i.test(x))
 assert(cash>0&&sales>0,'Cash or sales account unavailable')
 await accounts.first().selectOption({index:cash})
 await accounts.nth(1).selectOption({index:sales})
 const desc='Counter sale '+r.id
 await form.getByPlaceholder('e.g. Opening capital introduced').fill(desc)
 const amounts=form.getByPlaceholder('0.00')
 await amounts.nth(0).fill('173')
 await amounts.nth(3).fill('172')
 assert(await btn('Save draft').isDisabled())
 r.imbalance='blocked'
 await amounts.nth(3).fill('173')
 await btn('Save draft').click({timeout:5000})
 const entry=p.locator('article').filter({hasText:desc})
 await entry.getByRole('button',{name:'Post journal'}).click({timeout:7000})
 await p.getByText('Journal entry posted to the accounting ledger.').waitFor({timeout:6500})
 await p.reload()
 await entry.waitFor({timeout:8000})
 assert.equal(await entry.count(),1)
 assert.equal(await entry.getByRole('button',{name:'Post journal'}).count(),0)
 for(const title of ['Profit & loss','Balance sheet','Trial balance','Cash & bank movement']){
  const s=p.locator('section').filter({has:p.getByText(title,{exact:true})}).last()
  const body=await s.innerText({timeout:5000})
  r[title]=body.slice(0,310)
 }
 await p.screenshot({path:'qa-results/'+r.id+'-books.png',fullPage:true})
 const values=title=>[...r[title].matchAll(/\d+\.\d\d/g)].map(x=>Number(x[0]))
 const india=r.id==='IN-01'
 assert.deepEqual(values('Profit & loss'),[423,0,423])
 assert.deepEqual(values('Balance sheet'),india?[718,45,673,0]:[423,0,423,0])
 const trial=values('Trial balance')
 assert.deepEqual(trial,india?[173,0,545,0,0,45,0,673]:[173,0,250,0,0,423])
 assert.deepEqual(values('Cash & bank movement'),[173])
}
