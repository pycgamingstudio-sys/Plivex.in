import {quickInvoice} from './quick-invoice.mjs'
import {diagnostics} from './diagnostics.mjs'
import {phase30} from './phase30.mjs'
import {setupTrade,reports} from './trade.mjs'
import {invoice} from './invoice.mjs'
import {chromium} from '../../.qa-tools/node_modules/playwright/index.mjs'
import {randomBytes} from 'node:crypto'
import {appendFileSync,mkdirSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {start,origin} from './server.mjs'
const countries=[['IN','India','INR'],['US','United States','USD'],['GB','United Kingdom','GBP'],['AE','United Arab Emirates','AED'],['CA','Canada','CAD'],['AU','Australia','AUD'],['SG','Singapore','SGD']]
const mail='http://127.0.0.1:8025'
async function confirmation(email){
 for(let i=0;i<24;i++){
  const inbox=await (await fetch(mail+'/api/v1/messages?limit=500')).json()
  const m=inbox.messages.find(x=>x.To.some(y=>y.Address===email))
  if(m){
   const {HTML}=await (await fetch(mail+'/api/v1/message/'+m.ID)).json()
   const link=new URL(HTML.match(/href="([^"]*token=[^"]+)"/)[1].replaceAll('&amp;','&'))
   if(link.origin!=='http://127.0.0.1:9999'||link.pathname!=='/verify')throw Error('Unexpected mail destination')
   return link.href
  }
  await sleep(350)
 }
 throw Error('No confirmation')
}
mkdirSync('qa-results',{recursive:true})
await start()
const browser=await chromium.launch({channel:'chrome',headless:true})
async function exercise([country,name,currency],n){
 const id=country+'-'+String(n).padStart(2,'0')
 const context=await browser.newContext({viewport:n%2?{width:360,height:800}:{width:1366,height:900},serviceWorkers:'block',acceptDownloads:true})
 await context.route('**/*',route=>[origin,'http://127.0.0.1:9999'].includes(new URL(route.request().url()).origin)?route.continue():route.abort())
 const page=await context.newPage()
 page.setDefaultTimeout(14000)
 const result={id,stage:'registration',registered:false,confirmed:false,workspace:false,login:false,errors:[]}
 const email='shop-'+id.toLowerCase()+'@example.test',pw='Qa!5'+randomBytes(16).toString('hex')
 const button=name=>page.getByRole('button',{name,exact:typeof name==='string'})
 const home=()=>page.getByRole('heading',{name:'Home',exact:true}).waitFor({timeout:22000})
 diagnostics(page,result)
 page.on('response',r=>{
  const path=new URL(r.url()).pathname
  if(r.status()>=400&&result.errors.length<5 && !result.errors.some(([seen])=>path===seen))result.errors.push([path.replace(/[a-f0-9-]{20,}/gi,'_').slice(0,75),r.status()])
 })
 try{
  if(id==='IN-01'){
   for(const sep of ['?','#']){
    await page.goto(origin+'/'+sep+'error=invalid_request&error_code=bad_oauth_state&error_description=UNTRUSTED_QA')
    await page.getByText(/This sign-in request expired/).waitFor({timeout:18000})
    if(page.url()!==origin+'/login'||(await page.locator('body').innerText()).includes('UNTRUSTED_QA')) throw Error('callback not cleaned')
    console.log('RECOVERY CHECK',sep,'passed')
   }
  }
  await page.goto(origin+'/register')
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(pw)
  await page.locator('#confirm').fill(pw)
  await button('Create account').click()
  await page.getByText('Check your email',{exact:true}).waitFor()
  result.registered=true
  result.stage='mail'
  const link=await confirmation(email)
  result.stage='confirmation'
  await page.goto(link)
  await page.getByRole('heading',{name:'Choose your country.'}).waitFor()
  result.confirmed=true
  result.stage='country'
  const skip=button('Skip · Continue in English')
  if(await skip.isVisible())await skip.click()
  await button(new RegExp('^'+name+' '+currency)).click()
  const next=button('Continue')
  await next.click()
  await page.getByRole('textbox',{name:/Business or professional name/}).fill('QA Shop '+id)
  await next.click()
  await page.getByText(currency,{exact:true}).waitFor()
  result.stage='skip mobile and resume'
  await page.getByPlaceholder('Your mobile number').fill('5550123456')
  const checkpoint=page.waitForResponse(res=>res.url().includes('/workspace_setup_progress')&&res.request().method()==='POST'&&res.request().postDataJSON()?.state?.step===3).catch(()=>null)
  await button('Skip mobile number').click()
  await button(/^Business For shops/).waitFor()
  const saved=await checkpoint
  if(!saved?.ok()||saved.request().postDataJSON().state.phone!=='')throw Error('Skip checkpoint')
  const resumed=await context.newPage()
  resumed.setDefaultTimeout(14000)
  await resumed.goto(origin+'/')
  await resumed.getByRole('button',{name:/^Business For shops/}).waitFor()
  await resumed.close()
  result.resume='pass'
  await button(/^Business For shops/).click()
  await next.click()
  result.stage='provision'
  const consent=page.getByRole('checkbox',{name:/I agree to the Terms/})
  await page.getByText('Skipped',{exact:true}).first().waitFor()
  await consent.check()
  await button('Create my workspace').click()
  await home()
  result.workspace=true
  await context.clearCookies()
  if(n===1)console.log("Workspace created",id)
  const fresh=await browser.newContext({serviceWorkers:'block'})
  try{
   result.stage='login'
   await fresh.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const login=await fresh.newPage()
   diagnostics(login,result)
   login.setDefaultTimeout(15000)
   await login.goto(origin+'/login')
   await login.locator('#email').fill(email)
   await login.locator('#password').fill(pw)
   await login.getByRole('button',{name:'Log in',exact:true}).click()
   await login.getByRole('heading',{name:'Home',exact:true}).waitFor()
   result.login=true
   result.stage='pass'
   const language=login.getByRole('button',{name:'Skip · Continue in English',exact:true})
   if(await language.isVisible())await language.click()
   if(n>1){
     result.stage='directory'
     await login.setViewportSize({width:n%2?360:1366,height:820})
     await login.goto(origin+'/workspace/apps')
     const links=login.locator('section[aria-labelledby^="apps-"] a[data-module-group]')
     await links.first().waitFor()
     const idx=(n-2+countries.findIndex(c=>c[0]===country)*9)%await links.count()
     const link=links.nth(idx)
     result.module=await link.getAttribute('href')
     await link.click()
     await login.waitForURL(u=>u.pathname!=='/workspace/apps')
     await login.locator('h1,h2,h3').filter({visible:true}).first().waitFor()
     await login.waitForTimeout(500)
     const body=await login.locator('body').innerText()
     if(/page not found|404 not found|something went wrong|application error/i.test(body)||['/login','/register'].includes(new URL(login.url()).pathname))throw Error('Module landing failed')
     result.wide=await login.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
     result.stage='module checked'
     return !result.wide
   }
   try{
     if(process.env.QA_TAX_REGISTER){
       await invoice(login,origin,result,currency)
       if(result.stage!=='pdf checked')return false
       result.stage='Tax CSV'
       await login.goto(origin+'/tax-summary')
       const btn=login.getByRole('button',{name:'Export invoice tax CSV',exact:true})
       await btn.waitFor({timeout:12000})
       const [dl]=await Promise.all([login.waitForEvent('download',{timeout:10000}),btn.click()])
       const file='qa-results/'+country+'-tax.csv'
       await dl.saveAs(file)
       const lines=(await import('node:fs')).readFileSync(file,'utf8').trim().split(/\r?\n/)
       console.log('REGISTER',country,lines.length,lines[1]?.slice(-82))
       return lines.length===2&&lines[0]==='Invoice,Issue date,Currency,Recorded tax,Invoice total,Status'&&lines[1].includes('"'+currency+'"')&&Number(lines[1].split('","')[3])===0&&Number(lines[1].split('","')[4])===250
     }
     if(process.env.QA_QUOTE){
       await phase30(login,origin,result)
       return result.quoteOk
     }
     if(process.env.QA_REPEAT){
       await login.setViewportSize({width:360,height:800})
       await login.setViewportSize({width:1366,height:850})
       if(!process.env.QA_COUNTRY_USAGE)await setupTrade(login,origin,result)
       await login.setViewportSize({width:360,height:800})
       await invoice(login,origin,result,currency)
       result.first=result.stage
       if(process.env.QA_FX){
        const sql="select currency, total::int, functional_currency_code, fx_rate_used::int, invoice_snapshot->>'currency' from public.invoices where workspace_id in (select workspace_id from public.workspace_settings where country_code='"+country+"') and not is_draft"
        const row=(await import('node:child_process')).execFileSync('psql',['-X','-Atc',sql],{encoding:'utf8'}).trim()
        const dest=currency==='USD'?'EUR':'USD'
        console.log('FX_RESULT',country,result.first,row,result.amountWords,result.currencyLabel)
        return result.first==='pdf checked'&&row===[dest,250,currency,2,dest].join('|')
       }
       if(!result.issuedFile)return false
       result.openingCheck=result.opening
       delete result.opening
       await invoice(login,origin,result,currency,true)
       result.repeat=result.stage
       if(process.env.QA_CATALOGUE){
        console.log('PICKER',id,result.catalogSelected,result.first,result.repeat,result.links)
        return result.catalogSelected&&result.first==='pdf checked'&&result.repeat==='pdf checked'&&result.links===(country==='IN'?'2|1|2|0':'2|1|2|2')
       }
       if(process.env.QA_COUNTRY_USAGE){
         console.log('REGIONAL_USAGE',id,result.meter.join(','),result.links,result.first,result.repeat)
         return result.meter.join(',')==='t|0,t|1,t|2,t|2,t|3,t|4'&&result.first==='pdf checked'&&result.repeat==='pdf checked'&&result.links===(country==='IN'?'2|1|2|0':'2|1|2|2')
       }
       await phase30(login,origin,result)
       return result.editOk&&result.stockAfter===8&&result.first==='pdf checked'&&result.repeat==='pdf checked'&&result.links===(process.env.QA_INDIA?'2|1|2|0':'2|1|2|2')
     }
     try { await quickInvoice(login,result,currency) }
     catch(err) { result.quickInvoice='failed'; result.quickFailure=err.message.split('\n')[0].slice(0,95) }
     await setupTrade(login,origin,result)
     await invoice(login,origin,result,currency)
     await reports(login,origin,result,currency,confirmation)
   }catch(e){
     result.route=new URL(login.url()).pathname
     result.msg=(await login.getByRole('alert').allTextContents()).map(x=>x.slice(0,130))
     result.action=e.message.split('\n')[0].slice(0,90)
     await login.screenshot({path:'qa-results/'+id+'-attempt.png',fullPage:true}).catch(()=>{})
     throw e
   }
  }finally{await fresh.close()}
 }catch(e){
  result.failure=e.name
  if(n===1 && !result.login && !['mail','registration','confirmation'].includes(result.stage))await page.screenshot({path:'qa-results/'+id+'-failure.png'}).catch(()=>{})
  result.headings=(await page.getByRole('heading').allTextContents().catch(()=>[])).slice(0,3).map(x=>x.slice(0,65))
 }finally{
  appendFileSync('qa-results/accounts.jsonl',JSON.stringify(result)+'\n')
  if(n===1||!result.login)console.log(JSON.stringify(result))
  await context.close()
 }
 if(process.env.QA_PHASE60)return result.booksCsv==='pass'&&result.closing==='pass'&&result.campaignConsent==='pass'&&result.bank==='reconciled'&&!result.failure&&!Object.values(result).includes('failed')
 if(process.env.QA_REPORTS_ONLY)return result.booksCsv==='pass'&&!result.failure&&!Object.values(result).includes('failed')
 if(process.env.QA_PAY)return result.verifiedSlip==='pass'&&!result.failure
 if(process.env.QA_FOCUS)return result.bank==='reconciled'&&result.supportLifecycle==='pass'&&(['IN-01','AE-01'].includes(id)||result.verifiedSlip==='pass')&&!result.failure
 return result.publisherDenied===true && result.stage==='pdf checked' && !Object.values(result).includes('failed') && !result.failure
}
const batches=process.env.QA_REPORTS_ONLY||process.env.QA_DEEP?1:50
let total=0
for(let n=1;n<=batches;n++){
 const results=await Promise.all(countries.filter(c=>process.env.QA_FX||(!process.env.QA_TAX_REGISTER?["IN","GB"].includes(c[0]):c[0]!=="IN")).filter(c=>!process.env.QA_INDIA||c[0]==="IN").filter(c=>!process.env.QA_PAY||!['IN','AE'].includes(c[0])).map(c=>exercise(c,n)))
 total+=results.filter(Boolean).length
 console.log('QA_BATCH',n,total,n*7)
 if(results.every(v=>!v)&&n>2)break
}
await browser.close()
process.exit(total===(process.env.QA_FX?7:process.env.QA_INDIA?1:process.env.QA_PAY?5:process.env.QA_TAX_REGISTER?6:2)*batches?0:1)
