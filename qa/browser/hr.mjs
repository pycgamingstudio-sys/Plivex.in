import assert from 'node:assert/strict'
export async function hrFlows(p,o,r,check){
 const size=p.viewportSize()
 const welcome=p.getByRole('heading',{name:'Welcome to Plivex Enterprise',exact:true})
 const dismiss=async()=>{
  await p.getByRole('button',{name:/Let.s go/i}).first().click({timeout:6000})
  r.welcomeDismissed=(r.welcomeDismissed||0)+1
 }
 await p.addLocatorHandler(welcome,dismiss)
 await p.setViewportSize({width:360,height:800})
 const save=async(label,values,prepare)=>{
  const button=p.getByRole('button',{name:label,exact:true})
  const form=p.locator('form').filter({has:button})
  for(const [name,value] of Object.entries(values)){
   const item=form.locator('[name="'+name+'"]')
   if(value===null)await item.selectOption({index:1})
   else await item.fill(value)
  }
  if(prepare)await prepare(form,button)
  const request=p.waitForResponse(x=>x.url().includes('/rpc/main_workspace_hr_')&&x.request().method()==='POST',{timeout:13000}).catch(()=>null)
  await button.click()
  const response=await request
  assert(response?.ok()&&(await response.json()).ok,label+' rejected')
  await p.reload()
  await p.getByText('Employees in view',{exact:true}).waitFor()
  if(await welcome.isVisible())await dismiss()
 }
 try{
  await check(p,r,'department',async()=>{
   await save('Add department',{name:'QA Dispatch',code:'QAD'})
   await p.getByText(/QA Dispatch · QAD/).first().waitFor()
  })
  await check(p,r,'holiday',async()=>{
   await save('Add holiday',{name:'QA holiday',day:'2027-09-10'})
   await p.getByText(/QA holiday/).first().waitFor()
  })
  await check(p,r,'shift',async()=>{
   await save('Create shift',{name:'Morning team',starts_at:'08:00',ends_at:'16:00',break_minutes:'30'},async(form,button)=>{
    const boxes=form.getByRole('checkbox')
    assert.equal(await boxes.count(),7)
    assert.equal(await form.locator('input:checked').count(),5)
    for(const box of await boxes.all())await box.uncheck()
    await button.click()
    assert(await boxes.first().evaluate(el=>el.validity.customError))
    for(const day of ['Mon','Wed','Sat'])await form.getByLabel(day,{exact:true}).check()
    assert(await form.evaluate(f=>f.checkValidity()))
    assert(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1))
   })
   await p.getByText(/Mon, Wed, Sat/).first().waitFor()
  })
  if(r.shift==='pass')await check(p,r,'assignment',async()=>{
   await save('Assign shift',{employee_id:null,shift_id:null,starts_on:'2027-02-01',ends_on:'2027-02-28'})
   await p.getByText(/Test Staff .*Morning team/).first().waitFor()
  })
  await check(p,r,'contract',async()=>{
   await save('Add employment contract',{employee:null,from:'2026-01-01',to:'2026-12-31'})
   const section=p.locator('section').filter({has:p.getByRole('heading',{name:'Employment contracts'})}).last()
   await section.locator('p').filter({hasText:'Test Staff'}).first().waitFor()
  })
  await check(p,r,'leave',async()=>{
   await save('Add leave type',{name:'QA personal day'})
   const type=p.locator('select[name=leave_type_id] option').filter({hasText:'QA personal day'}).first()
   const id=await type.getAttribute('value')
   assert(id)
   await p.locator('select[name=leave_type_id]').selectOption(id)
   await save('Submit leave request',{employee_id:null,starts_on:'2027-03-03',ends_on:'2027-03-03'})
   await p.getByText(/Test Staff .*QA personal day/).first().waitFor()
   const approve=p.getByRole('button',{name:'Approve',exact:true}).first()
   await approve.click()
   await p.getByText(/· approved$/i).first().waitFor()
   await p.reload()
   await p.getByText(/· approved$/i).first().waitFor()
  })
  await check(p,r,'attendance',async()=>{
   await p.getByText('Record attendance for an employee',{exact:true}).click()
   await save('Save attendance record',{employee_id:null,checked_in:'2026-11-04T09:00',checked_out:'2026-11-04T17:00'})
   assert.equal(await p.getByText('No attendance records yet.').count(),0)
  })
 }finally{await p.removeLocatorHandler(welcome);await p.setViewportSize(size)}
}
