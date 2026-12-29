import { lessons } from './plivex-lessons.mjs'
import { products, regions, industries } from '../src/components/landing/catalog.mjs'
import { countries, topics } from '../src/components/landing/guides.mjs'

export const templates = {
  'invoice-register':'Invoice reference,Customer,Issue date,Due date,Currency,Total,Paid,Balance',
  'quote-review':'Quote reference,Customer,Revision,Item,Quantity,Unit price,Currency,Expiry,Approved by',
  'purchase-order':'PO reference,Supplier,Item,Units ordered,Unit cost,Currency,Expected date',
  'stock-count':'SKU,Warehouse,Recorded count,Physical count,Variance,Checked by',
  'payment-follow-up':'Invoice,Customer,Amount due,Currency,Due date,Last contact,Next action,Owner',
  'expense-log':'Date,Vendor,Category,Amount,Currency,Receipt reference,Approved by',
  'lead-tracker':'Lead,Source,Stage,Owner,Next step,Follow-up date',
  'project-tasks':'Project,Task,Owner,Due date,Dependency,Status',
  'ticket-register':'Ticket,Order reference,Issue,Assigned to,Priority,Resolution,Closed date',
  'cash-plan':'Week,Currency,Opening cash,Expected receipts,Expected payments,Closing cash'
}

const roles = [
  ['Owner','nova'],['Founder','insights'],['CEO','work'],['CFO','money'],['Accountant','tax'],
  ['Sales manager','customers'],['HR manager','people'],['Warehouse manager','inventory'],['Employee','work']
]
const sizes = [
  ['Solo professional','sell'],['Freelancer','documents'],['Small business','customers'],['Growing team','work'],
  ['Mid-sized business','buy'],['Large business','insights'],['Enterprise','access']
]
const exercises = {
  nova:['A customer paid 600 against 900 yesterday. What should you check before asking Nova to draft a reminder?','Match the receipt first. Only 300 remains before any other adjustments. Check the due date.'],
  sales:['12 chairs were quoted at 80 each. The agreement permits partial billing. What is due before tax for 8 delivered chairs?','8 × 80 = 640. Keep the remaining 4 on the order.'],
  collections:['Invoice A is due tomorrow. Invoice B was due last week but is disputed. Which should receive an automatic overdue message today?','Neither. A is still current. Assign the dispute on B for review.'],
  crm:['The buyer, signer and recipient are three different people. What should support receive?','Supply the order reference, agreed scope, delivery contact and promised date. Limit private details to those required.'],
  stock:['The purchase order shows 60 units, the bill 60 and the count 54. What quantity belongs on the receipt?','Record 54 after recounting. Ask the supplier to account for the remaining 6.'],
  books:['Two invoices total 750. A 745 deposit appears in the bank. Can you mark both paid?','Check the remittance and any documented fee of 5 before matching. Do not assume the difference is a fee.'],
  tax:['A saved invoice and the summary show different values. What do you check first?','Compare dates, document status, adjustments, taxable amount and tax lines before exporting.'],
  people:['One employee’s total changed this month. What should a reviewer inspect?','Compare pay components, attendance, approved leave and one-off changes privately before release.'],
  reports:['Sales total 10,000 and receipts total 4,000 for those same invoices. What remains outstanding before credits?','6,000. It belongs in receivables and cannot be treated as cash received.'],
  connect:['You have 800 customer rows and two share a name. Should both be removed?','Check stable IDs and contact details. Test a small batch and confirm whether they are actually duplicates.']
}

const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const link = (path,title) => '<a href="'+path+'">'+esc(title)+'</a>'
const grid = items => '<section>'+items.join('')+'</section>'
const byProduct = list => grid(list.map(([name,id])=>link('/explore/'+id+'/',name+' · '+products.find(row=>row[0]===id)[1])))
const styles = `
*{box-sizing:border-box}body{margin:auto;max-width:1080px;padding:20px;background:linear-gradient(#eff6ff,white 650px);color:#102344;font:17px/1.65 system-ui}
nav,footer{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;font-size:15px}nav a:first-child{margin-right:auto;font-size:23px;letter-spacing:-1px;font-weight:850}
a{color:#1749d8;font-weight:650;text-decoration:none}a:hover{text-decoration:underline}article{max-width:760px;margin:7vh auto}
h1{font-size:clamp(34px,6vw,62px);line-height:1.06;letter-spacing:-.05em;margin:15px 0 25px}h2{margin-top:40px;font-size:24px;letter-spacing:-.03em}
small{color:#1749d8;font-size:13px;font-weight:750;letter-spacing:.08em;text-transform:uppercase}p{color:#475569}
section{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,212px),1fr))}
section>* ,details,form{border:1px solid #dbe7f9;border-radius:18px;padding:20px;background:white}
section a:hover{border-color:#1749d8}summary{cursor:pointer;font-weight:700}details{margin:12px 0}footer{padding:30px 0;border-top:1px solid #dbe7f9}
fieldset{padding:0;border:0;margin:0;min-width:0}select,input,button{display:block;width:100%;max-width:100%;padding:12px;font:inherit;border:1px solid #879cb4;border-radius:10px;background:white;color:inherit;margin:6px 0 15px}button{background:#1749d8;color:white;cursor:pointer}output{font-weight:bold}li{margin:8px 0}
`

export function directory() {
  const pages = new Map()
  function page(path,category,title,intro,body) {
    const url = 'https://www.plivex.in'+path
    const schema = {'@context':'https://schema.org','@type':'WebPage',name:title,description:intro,url}
    pages.set(path,`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | Plivex</title><meta name="description" content="${esc(intro)}"><link rel="canonical" href="${url}">
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<','\\u003c')}</script><style>${styles}</style></head>
<body><nav><a href="/">Plivex</a><a href="/explore/">Products</a><a href="/solutions/">Solutions</a><a href="/pricing">Pricing</a><a href="/register">Start free →</a></nav>
<main><article><small>${esc(category)}</small><h1>${esc(title)}</h1><p>${esc(intro)}</p>${body}
<p>Features vary by country, plan and permissions. Review availability in your workspace before relying on a workflow.</p></article></main>
<footer><a href="/academy/">Academy</a><a href="/blog/">Guides</a><a href="/tools/">Free tools</a><a href="/trust/">Trust centre</a><a href="/contact-us">Contact</a></footer></body></html>`)
  }
  page('/explore/','Product directory','Find your next task','Explore Plivex by business function, then follow a worked example.',
    grid(products.map(([id,name])=>link('/explore/'+id+'/',name)))+'<h2>Country guides</h2>'+grid(countries.map(([name],i)=>link('/'+regions[i]+'/',name))))
  for(const [id,name,title,intro,features,guide] of products) {
    const topic = topics.find(item=>item[0]===guide)
    const [,slug,heading,hindi,start,example,check,summary] = lessons.find(row=>row[0]===id)
    const path = '/learn/'+slug+'/'
    page(path,name,heading,start,
      '<p><a href="#hindi" lang="hi">हिंदी में सारांश पढ़ें ↓</a></p><h2>Worked example</h2><p>'+esc(example)+'</p>'+
      '<h2>What to check</h2><p>'+esc(check)+'</p><div id="hindi" lang="hi"><h2>'+esc(hindi)+'</h2><p>'+esc(summary)+'</p></div>'+
      grid([link('/explore/'+id+'/',name),link('/blog/'+guide+'/',topic[2])]))
    page('/explore/'+id+'/',name,title,intro,grid([link(path,heading+' →')])+'<h2>Topics to explore</h2><ul>'+features.split('|').map(f=>'<li>'+esc(f)+'</li>').join('')+
      '</ul><h2>In practice</h2><p>'+esc(topic[3])+'</p>'+link('/blog/'+guide+'/',topic[2])+'<h2>Try an exercise</h2>'+link('/academy/#'+guide,'Practice with sample records'))
  }
  const examples = [
    ['Pune furniture order',20,1800,12000],['Portland studio commission',8,125,300],['Bristol consulting project',5,480,800],
    ['Dubai supply order',30,95,1000],['Toronto delivery',12,65,200],['Melbourne installation',6,120,250],['Singapore design milestones',3,1500,1500]
  ]
  countries.forEach(([name,code,context],i)=>{
    const [job,count,price,paid]=examples[i]
    const money=n=>new Intl.NumberFormat('en-'+regions[i].replace('uk','gb').toUpperCase(),{style:'currency',currency:code,currencyDisplay:'code'}).format(n)
    page('/'+regions[i]+'/','Plivex in '+name,'Running a business in '+name,context,
      '<h2>'+job+'</h2><p>Sample amounts before tax and fees. For '+count+' units of work or goods at '+money(price)+' each, the total is '+money(count*price)+'. A payment of '+money(paid)+' leaves '+money(count*price-paid)+' outstanding.</p>'+
      '<h2>Before sending</h2><p>Check the workspace country, customer address, invoice currency and local tax treatment. Confirm local support separately for returns and payroll.</p>'+
      grid([link('/blog/'+code.toLowerCase()+'/',code+' invoice checklist'),link('/explore/money/','Match the payment'),link('/pricing','Check plans')]))
  })
  page('/solutions/','Industry playbooks','What does your team do?','Start with a situation from your industry. Each example leads to a relevant part of Plivex.',
    industries.map(([name,id,example])=>'<details><summary>'+esc(name)+'</summary><p>'+esc(example)+'</p>'+link('/explore/'+id+'/','Explore '+products.find(p=>p[0]===id)[1])+'</details>').join('')+
    '<h2 id="roles">By responsibility</h2>'+byProduct(roles)+'<h2 id="size">By business size</h2>'+byProduct(sizes))
  page('/academy/','Plivex Academy','Practise a business decision','Read a short guide, try the scenario and reveal the answer. All records in these lessons are fictional.',
    '<h2>Practical guides · हिंदी सारांश</h2>'+grid(lessons.map(([,slug,title])=>link('/learn/'+slug+'/',title)))+
    topics.map(([id,name,title],i)=>'<h2 id="'+id+'">'+(i+1)+'. '+esc(name)+'</h2>'+link('/blog/'+id+'/',title)+'<p>'+esc(exercises[id][0])+'</p><details><summary>Check your answer</summary>'+esc(exercises[id][1])+'</details>').join(''))
  page('/tools/','Free tools','Business calculators and CSV templates','Use one currency throughout. Enter your own rates. These estimates run in your browser and do not submit records to Plivex.',
    '<form id="calculator"><label>Choose a calculator<select></select></label><fieldset></fieldset><button>Calculate</button><output aria-live="polite"></output><noscript>Enable JavaScript to calculate.</noscript></form><script type="module" src="/plivex-tools.mjs"></script><h2>Download blank CSV templates</h2>'+
    grid(Object.keys(templates).map(key=>link('/tools/'+key+'.csv',key.replaceAll('-',' ')+' ↓'))))
  page('/trust/','Trust centre','Your team makes the decision','Review the records behind an AI answer before using it to contact a customer or approve a payment.',
    '<h2>Working with Nova</h2><p>Check dates, currencies and source invoices. A recent payment may change an answer. Confirm important decisions with the person responsible.</p><h2>Access reviews</h2><p>Use individual accounts, grant only the roles each person needs and review access when someone leaves. Keep payroll details and private customer records out of public demonstrations.</p>'+
    grid([link('/privacy-policy','Privacy policy'),link('/terms-and-conditions','Terms'),link('/explore/access/','Team permissions'),link('/contact-us','Contact support')]))
  return pages
}
