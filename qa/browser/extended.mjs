import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const click=(p,name)=>p.getByRole('button',{name,exact:true}).filter({visible:true}).first().click({timeout:9000})
const screen=(p,r,key)=>p.screenshot({path:'qa-results/'+r.id+'-'+key+'.png',fullPage:true})
export async function payroll(p,o,r,check){
 if(r.id.startsWith('AE'))await check(p,r,'uaeSalary',async()=>{
   const form=p.locator('form').filter({hasText:'Create UAE payroll profile'})
   for(const [k,v] of Object.entries({name:'Orchid Analyst',employee_code:'QA-UAE',hire_date:'2026-01-01',basic_salary:'5000',housing_allowance:'1000',transport_allowance:'250'}))await form.locator('[name='+k+']').fill(v,{timeout:8000})
   await click(form,'Create UAE payroll profile')
   await p.getByText(/AED 5000/).first().waitFor({timeout:8000})
   await p.reload()
   await p.getByText(/AED 5000/).first().waitFor({timeout:9000})
   await click(p,'Base-pay preview')
   await p.getByText(/Gross AED 6250.*deductions AED 0.*net before statutory AED 6250/).first().waitFor({timeout:7500})
   r.uaePreview=true
   await screen(p,r,'uae')
 })
 else if(!r.id.startsWith('IN'))await check(p,r,'schedule',async()=>{
   const toggle=p.locator('summary').filter({hasText:'Automatic monthly drafts'}).first()
   await toggle.click({timeout:8500})
   await p.getByText('Set up a monthly schedule',{exact:true}).click()
   const form=p.locator('form').filter({hasText:'Submit schedule for review'})
   await form.locator('[name=person]').selectOption({index:1})
   for(const [k,v] of Object.entries({start:'2027-01',end:'2027-12',gross:'5000',basis:'Example schedule for QA only'}))await form.locator('[name='+k+']').fill(v)
   for(const input of await form.locator('input[type=number]').all())if(await input.getAttribute('name')!=='gross')await input.fill('0')
   await form.locator('input[name^="employer/"]').first().fill('125')
   const line=form.locator('fieldset').first()
   await click(line,'Add band')
   await line.getByLabel('Up to gross').first().fill('5000')
   await line.getByLabel('Rate %').first().fill('10')
   const end=form.locator('[name=end]')
   for(const [month,reason] of [['2026-12',/before the first/],['2028-01',/up to 12/]]){
    await end.fill(month)
    await click(form,'Submit schedule for review')
    await form.getByRole('alert').filter({hasText:reason}).waitFor()
   }
   await end.fill('2027-12')
   r.invalidPeriods='blocked'
   await click(form,'Submit schedule for review')
   await p.getByText('Schedule saved for independent accountant review.',{exact:true}).waitFor({timeout:7000})
   await p.reload()
   await toggle.click()
   await p.locator('summary').filter({hasText:/2027-01.*2027-12.*For review/}).first().click({timeout:7000})
   await p.getByText(/Gross 5000.*Net 4500.*Employer contributions 125/).first().waitFor()
   await screen(p,r,'schedule')
 })
}
export async function extended(p,o,r,check,confirmation){
 if(!process.env.QA_PAY){
 await check(p,r,'hub',async()=>{
  const size=p.viewportSize()
  try{
  await p.setViewportSize({width:360,height:800})
  await p.goto(o+'/workspace/people-work')
  const nav=p.getByRole('navigation',{name:'People & Work tools'})
  await nav.waitFor()
  assert.equal(await nav.locator('a').count(),6)
  assert(!/production boundary|acceptance gate|green CI/i.test(await p.locator('body').innerText()))
  assert(await nav.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
  await nav.getByRole('link',{name:/Human Resources/}).click()
  await p.waitForURL('**/workspace/hr')
  }finally{await p.setViewportSize(size)}
 })
 await check(p,r,'stockEdit',async()=>{
  await p.goto(o+'/workspace/stock')
  const row=p.getByRole('row').filter({hasText:'Office Paper'}).filter({visible:true}).first()
  await click(row,'Edit product')
  const d=p.getByRole('dialog').filter({visible:true}).last()
  await d.getByLabel(/^Low-stock/).fill('9')
  await click(d,'Save product')
  await d.waitFor({state:'hidden',timeout:8000})
  await p.reload()
  await p.getByPlaceholder('Search products…').fill('PAPER-'+r.id)
  await click(row,'Edit product')
  assert.equal(await d.getByLabel(/^Low-stock/).inputValue(),'9')
  assert.equal(await d.getByLabel('Quantity',{exact:true}).inputValue(),'8')
 })
 await check(p,r,'receipt',async()=>{
  await p.goto(o+'/workspace/sales')
  const card=p.getByText('Maple Trading',{exact:true}).filter({visible:true}).first().locator('xpath=ancestor::*[.//button[normalize-space(.)="Record payment"]][1]')
  for(const [amount,bal] of [['100',250],['150',150]]){
   await click(card,'Record payment')
   const form=p.locator('form').filter({hasText:'Confirm payment'})
   const input=form.getByLabel('Amount received')
   assert.equal(Number(await input.getAttribute('max')),bal)
   await input.fill(String(bal+1))
   assert(await form.getByRole('button',{name:'Confirm payment'}).isDisabled())
   await input.fill(amount)
   await form.locator('select').first().selectOption('cash')
   const wait=p.waitForResponse(x=>x.url().includes('record-invoice-payment'),{timeout:10000}).catch(()=>null)
   await click(form,'Confirm payment')
   const res=await wait
   r.paymentCode=res?.status()
   assert(res?.ok(),'Receipt rejected')
   await form.waitFor({state:'hidden',timeout:6500})
   await p.reload()
   await p.getByText(amount==='100'?'Partially paid':'Paid',{exact:true}).filter({visible:true}).first().waitFor({timeout:8000})
   r.received=(r.received||0)+Number(amount)
  }
  await screen(p,r,'paid')
 })
 const welcome=p.getByRole('button',{name:/Let.s go/i}).first()
 await p.addLocatorHandler(welcome,async()=>{await welcome.click()})
 }
 if(process.env.QA_PAY){
   const welcome=p.getByRole('button',{name:/Let.s go/i}).first()
   await p.addLocatorHandler(welcome,async()=>{await welcome.click()})
 }
 const {ctx,peer}=await invite(p,o,r,confirmation,'accountant')
 if(r.invite==='pass'){
 if(!process.env.QA_PAY){
 await check(p,r,'notice',async()=>{
  await p.goto(o+'/workspace/messages')
  const audience=p.getByLabel(/Audience/).first()
  await audience.selectOption('announcements',{timeout:8500})
  await p.getByLabel('Conversation title').fill('Stock review')
  await click(p,'Open chat')
  const msg='Review count '+r.id
  await p.getByLabel('Message',{exact:true}).fill(msg,{timeout:8000})
  await click(p,'Send')
  await p.locator('p').filter({hasText:msg}).first().waitFor({timeout:8000})
  const wait=p.waitForEvent('download',{timeout:6500})
  await click(p,'Export visible announcements')
  const file='qa-results/'+r.id+'-announcement.txt'
  await (await wait).saveAs(file)
  assert(readFileSync(file,'utf8').includes(msg))
  r.announcementExport=true
  await peer.goto(p.url())
  await peer.getByText(msg,{exact:true}).first().waitFor()
  r.peerRead=true
  await click(peer,'Got it')
  await peer.getByText('Acknowledged',{exact:true}).first().waitFor()
  r.ack=true
 })
 await check(p,r,'privateChat',async()=>{
   await p.goto(o+'/workspace/messages')
   await p.locator('input[name=colleague]').first().check({timeout:8000})
   await click(p,'Open chat')
   const body='Private receipt '+r.id
   await p.getByLabel('Message',{exact:true}).fill(body,{timeout:8000})
   await click(p,'Send')
   await p.locator('p').filter({hasText:body}).first().waitFor()
   await peer.goto(p.url())
   await peer.getByText(body,{exact:true}).first().waitFor()
   assert.equal(await peer.getByText('Export visible announcements').count(),0)
   await peer.getByLabel('Message',{exact:true}).fill('Noted '+r.id)
   r.peerPrivateRead=true
   await click(peer,'Send')
   await peer.locator('p').filter({hasText:'Noted '+r.id}).first().waitFor()
   await p.reload()
   await p.getByText('Noted '+r.id,{exact:true}).first().waitFor()
 })
 await check(peer,r,'privacy',async()=>{
   const staff={id:r.id}
   const employee=await invite(p,o,staff,confirmation,'employee')
   try{
    assert.equal(staff.invite,'pass')
    await peer.goto(o+'/workspace/messages')
    await peer.locator('label').filter({hasText:/ · employee/i}).locator('input[name=colleague]').first().check({timeout:9000})
    await click(peer,'Open chat')
    const message='Employee private note '+r.id
    await peer.getByLabel('Message',{exact:true}).fill(message)
    await click(peer,'Send')
    await peer.locator('p').filter({hasText:message}).first().waitFor()
    const room=peer.url()
    assert(new URL(room).searchParams.has('room'))
    await employee.peer.goto(room)
    await employee.peer.getByText(message,{exact:true}).first().waitFor()
    await p.goto(room)
    await p.getByText(/Chat unavailable/).first().waitFor({timeout:7000})
    assert.equal(await p.getByText(message,{exact:true}).count(),0)
    r.adminDenied=true
    const audience=employee.peer.getByLabel(/Audience/).first()
    await employee.peer.goto(o+'/workspace/messages')
    await audience.waitFor()
    assert.equal(await audience.locator('option[value=announcements]').count(),0)
    r.staffCannotAnnounce=true
    rooms.push({room,id:r.id,message})
    if(rooms.length===7)ready()
    await Promise.race([allRooms,new Promise(resolve=>setTimeout(resolve,45000).unref())])
    const other=rooms.find(x=>x.id!==r.id)
    assert(other)
    await employee.peer.goto(other.room)
    await employee.peer.getByText(/Chat unavailable/).first().waitFor()
    assert.equal(await employee.peer.getByText(other.message,{exact:true}).count(),0)
    r.otherWorkspaceDenied=true
    await p.goto(o+'/workspace/messages')
    await p.getByLabel(/Audience/).first().selectOption('groups')
    await p.getByLabel('Conversation title').fill('Counting team')
    await p.getByLabel('Role group').selectOption('employee')
    await click(p,'Open chat')
    await p.getByLabel('Message',{exact:true}).fill('Check stock '+r.id)
    await click(p,'Send')
    await p.locator('p').filter({hasText:'Check stock '+r.id}).first().waitFor()
    await employee.peer.goto(p.url())
    await employee.peer.getByText('Check stock '+r.id,{exact:true}).first().waitFor()
    await peer.goto(p.url())
    await peer.getByText(/Chat unavailable/).first().waitFor()
    r.groupScoped=true
   }finally{await employee.ctx.close()}
 })
 }
 if(r.schedule==='pass')await check(peer,r,'approval',async()=>{
   await peer.goto(o+'/workspace/hr')
   await peer.locator('summary').filter({hasText:'Automatic monthly drafts'}).first().click()
   await peer.locator('summary').filter({hasText:/2027-01.*For review/}).first().click()
   await click(peer,'Approve schedule')
   await peer.locator('summary').filter({hasText:/2027-01.*Approved/}).first().waitFor()
 })
 }
 if(r.invite==='pass'){
    r.peerHeadings=(await peer.getByRole('heading').allTextContents()).slice(0,6).map(x=>x.slice(0,55))
    r.peerButtons=(await peer.getByRole('button').allTextContents()).filter(Boolean).slice(-7).map(x=>x.slice(0,42))
 }
 if(r.approval==='pass')await check(p,r,'annualDrafts',async()=>{
  r.months=0
  for(let m=1;m<=(process.env.QA_FOCUS&&!process.env.QA_YEAR?1:12);m++){
   const period='2027-'+String(m).padStart(2,'0')
   await p.goto(o+'/workspace/payroll')
   await p.getByText('New monthly run',{exact:true}).click({timeout:11000})
   const form=p.locator('form').filter({hasText:'Create draft'}).first()
   await form.locator('[name=period]').fill(period)
   for(const [name,index] of [['expense_account',1],['wages_account',1],['statutory_account',2]])await form.locator('[name='+name+']').selectOption({index})
   await click(form,'Create draft')
   const summary=p.locator('summary').filter({hasText:period}).filter({hasText:'Awaiting accountant'}).first()
   await summary.click({timeout:9500})
   const detail=await summary.locator('..').innerText()
   assert.match(detail,/Gross 5000.*Deductions 500.*Net 4500.*Employer contributions 125/)
   r.months++
  }
  await p.reload()
  if(process.env.QA_FOCUS)return
  await p.locator('summary').filter({hasText:'2027-12'}).first().waitFor()
  assert.equal(await p.locator('summary').filter({hasText:/2027-.*Awaiting accountant/}).count(),12)
 })
 if(r.annualDrafts==='pass')await check(p,r,'verifiedSlip',async()=>{
   peer.on('response',async res=>{
    if(res.url().includes('/rpc/workspace_monthly_pay')||res.url().includes('/rpc/get_access_status')){
     const data=await res.json().catch(()=>({}))
     console.log('ACCOUNTANT',r.id,res.status(),data.plan,data.features?.payroll,data.review,data.drafts?.length,data.code)
    }
   })
   await peer.goto(o+'/workspace/payroll')
   const popup=peer.getByRole('button',{name:/Let.s go/i}).first()
   await peer.getByRole('heading').first().waitFor({timeout:10000})
   if(await popup.isVisible())await popup.click().catch(()=>{})
   await peer.waitForTimeout(1500)
   console.log('ACCOUNTANT_PAGE',r.id,new URL(peer.url()).pathname,(await peer.getByRole('heading').allTextContents()).slice(-4),(await peer.locator('summary').allTextContents()).slice(-3))
   await peer.screenshot({path:'qa-results/'+r.id+'-reviewer.png',fullPage:true})
   await peer.locator('summary').filter({hasText:/Awaiting accountant/}).first().waitFor({state:'attached',timeout:16000})
   const dismiss=peer.getByRole('button',{name:/Let.s go/i}).first()
   if(await dismiss.isVisible())await dismiss.click({timeout:4000}).catch(()=>{})
   await peer.getByRole('heading',{name:'Payslips',exact:true}).first().waitFor({timeout:10000})
   console.log('PAY_REVIEW',r.id,(await peer.locator('summary').allTextContents()).slice(-2))
   const summary=peer.locator('summary').filter({hasText:/2027-01.*Awaiting accountant/}).first()
   await summary.waitFor({state:'attached',timeout:13000})
   await summary.click({timeout:10000})
   await click(summary.locator('..'),'Verify this assessment')
   await peer.locator('summary').filter({hasText:/2027-01.*Verified/}).first().waitFor({timeout:8000})
   r.accountantVerified=true
   await p.reload()
   const run=p.getByText(/^2027-01(?:-01)? · draft$/).first().locator('xpath=ancestor::*[.//button[normalize-space(.)="Calculate verified payslips"]][1]')
   await run.waitFor({timeout:6000}).catch(async()=>{
     console.log('PERIOD',r.id,(await p.locator('body').innerText()).split('\\n').filter(x=>x.includes('draft')).slice(-5))
     throw Error('January draft not found')
   })
   assert.equal(await run.getByRole('button',{name:'Calculate verified payslips',exact:true}).count(),1)
   await click(run,'Calculate verified payslips')
   const slip=p.locator('summary').filter({hasText:/2027-01.*4500 net/}).first()
   await slip.click({timeout:10000})
   assert.match(await slip.locator('..').innerText(),/Gross 5000.*Deductions 500.*Employer contributions 125/)
   await p.reload()
   await slip.waitFor({timeout:12000})
   await slip.click()
   await screen(p,r,'verified-slip')
 })
 await ctx.close()
 if(process.env.QA_PAY)return
 await check(p,r,'novaComposer',async()=>{
  await p.goto(o+'/nova')
  const input=p.getByPlaceholder(/Ask about sales/).first()
  await input.waitFor({timeout:9000})
  const send=p.getByRole('button',{name:'Send message',exact:true}).first()
  assert(await send.isDisabled())
  await input.fill('Show overdue invoices')
  assert(await send.isEnabled())
  await input.fill('')
  assert(await send.isDisabled())
  r.composer='pass'
  const panel=p.locator('.nvh-blocks').first()
  await panel.waitFor({timeout:12000})
  r.overview=(await panel.innerText()).slice(0,200)
  assert.match(r.overview,/250/)
  await screen(p,r,'overview')
  return 'overview opened'
 })
}

const rooms=[]
let ready
const allRooms=new Promise(resolve=>ready=resolve)
async function invite(p,o,r,confirmation,role){
 const ctx=await p.context().browser().newContext({serviceWorkers:'block'})
 await ctx.route('**/*',route=>[o,'http://127.0.0.1:9999'].includes(new URL(route.request().url()).origin)?route.continue():route.abort())
 const peer=await ctx.newPage()
 peer.setDefaultTimeout(11500)
 const english=peer.getByRole('button',{name:'Skip · Continue in English',exact:true}).first()
 await peer.addLocatorHandler(english,async()=>{await english.click()})
 for(const client of [peer]){
  const welcome=client.getByRole('button',{name:/Let.s go/i}).first()
  await client.addLocatorHandler(welcome,async()=>{await welcome.click({timeout:5000})})
 }
 peer.on('response',res=>{
  if(res.status()>=400&&res.url().includes('/rpc/'))r.peerError=new URL(res.url()).pathname.slice(0,89)+' '+res.status()
 })
 try{
  const email=role+'-'+r.id.toLowerCase()+'@example.test'
  await p.goto(o+'/team-management')
  await click(p,'Add team member')
  await p.getByLabel(/Member email address/).fill(email,{timeout:8000})
  await p.getByLabel('Member name').fill(role==='accountant'?'Cedar Accountant':'Elm Assistant')
  await p.getByLabel(/Select role/).first().selectOption(role)
  const sent=p.waitForResponse(x=>x.url().includes('/send-team-invite'),{timeout:8000}).catch(()=>null)
  await click(p,'Send invite')
  const inviteResult=await sent
  r.inviteHttp=inviteResult?.status()
  if(inviteResult&&!inviteResult.ok()){
    const error=String((await inviteResult.json()).error)
    if(/^Could not [a-z ]+$/i.test(error))r.inviteIssue=error
    throw Error('Invitation rejected')
  }
  const code=await p.locator('p.font-mono-ui').first().innerText({timeout:7000})
  await peer.goto(o+'/register?invite_token='+encodeURIComponent(code.trim()))
  const pw='Qa!5'+randomBytes(16).toString('hex')
  await peer.locator('#email').fill(email)
  await peer.locator('#password').fill(pw)
  await peer.locator('#confirm').fill(pw)
  await click(peer,'Create account')
  await peer.getByText('Check your email',{exact:true}).waitFor()
  const accepted=peer.waitForResponse(x=>x.url().includes('/verify-invite-code'),{timeout:18500}).catch(()=>null)
  await peer.goto(await confirmation(email))
  const response=await accepted
  r.acceptHttp=response?.status()
  if(response&&!response.ok()){
   const reason=(await response.json()).error
   r.joinReason=/^PLAN_(LIMIT_REACHED|FEATURE_LOCKED)[|a-z_0-9-]+$/i.test(reason)?reason:['User already bound to another workspace','Invite already used','Invite expired'].includes(reason)?reason:'other rejection'
  }
  assert(response?.ok())
  await peer.goto(o+'/workspace/messages')
  r.invite='pass'
 }catch(err){
  r.invite='failed'
  r.inviteStep=err.name
  console.log('ISSUE',r.id,'invite',r.inviteHttp,r.acceptHttp,err.name)
 }

 return {ctx,peer}
}
