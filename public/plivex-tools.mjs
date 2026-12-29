// Generic planning arithmetic. Users supply their own rates and currency.
export const tools = [
  ['Gross profit','Revenue|Cost of sales','Revenue minus cost of sales',(a,b)=>a-b],
  ['Gross margin','Revenue|Cost of sales','Gross profit as a percentage of revenue',(a,b)=>(a-b)/a*100,'%'],
  ['Markup','Selling price|Cost','Profit as a percentage of cost',(a,b)=>(a-b)/b*100,'%'],
  ['Discounted price','Original price|Discount (%)','Price after discount',(a,b)=>b<=100?a*(1-b/100):NaN],
  ['Add GST or VAT','Net amount|Your rate (%)','Total including the rate you entered',(a,b)=>a*(1+b/100)],
  ['Extract GST or VAT','Tax-inclusive amount|Your rate (%)','Tax included in the total',(a,b)=>a*b/(100+b)],
  ['Break-even units','Fixed costs|Unit price|Variable cost per unit','Units needed to cover fixed costs',(a,b,c)=>b>c?Math.ceil(a/(b-c)):NaN],
  ['Closing cash','Opening cash|Cash received|Cash paid','Cash at the end of the period',(a,b,c)=>a+b-c],
  ['Stock value','Quantity|Cost per unit','Total at a single unit cost',(a,b)=>a*b],
  ['Reorder point','Daily usage|Lead time in days|Safety stock','Reorder at this many units',(a,b,c)=>Math.ceil(a*b+c)],
  ['Days of stock','Units in stock|Units used per day','Days of cover at current usage',(a,b)=>a/b],
  ['Outstanding balance','Invoice total|Amount paid|Credits','Remaining amount or negative credit balance',(a,b,c)=>a-b-c],
  ['Sales growth','Current sales|Previous sales','Change compared with previous sales',(a,b)=>(a-b)/b*100,'%'],
  ['Collection rate','Collected from this batch|Total invoiced in this batch','Share collected',(a,b)=>a/b*100,'%'],
  ['Hourly project cost','Hours|Hourly rate|Materials','Labour plus materials',(a,b,c)=>a*b+c],
  ['Runway','Available cash|Monthly net cash burn','Months at constant burn',(a,b)=>a/b],
  ['Average order value','Sales|Number of orders','Sales per order',(a,b)=>a/b],
  ['Lead conversion','Won leads|Total leads','Share of leads won',(a,b)=>a<=b?a/b*100:NaN,'%'],
  ['Budget remaining','Budget|Actual costs','Negative values show overspend',(a,b)=>a-b],
  ['Inventory turnover','Cost of sales|Average inventory value','Turns in the same reporting period',(a,b)=>a/b]
]

if (typeof document !== 'undefined') {
  const form = document.querySelector('#calculator')
  const select = form.querySelector('select')
  const inputs = form.querySelector('fieldset')
  const answer = form.querySelector('output')
  tools.forEach(([name],i)=>select.add(new Option(name,String(i))))
  function setup() {
    inputs.replaceChildren()
    answer.textContent = ''
    for (const name of tools[select.selectedIndex][1].split('|')) {
      const field = document.createElement('input')
      Object.assign(field,{type:'number',min:'0',step:'any',required:true,inputMode:'decimal'})
      const label = document.createElement('label')
      label.append(name,field)
      inputs.append(label)
    }
  }
  select.onchange = setup
  form.oninput = () => { answer.textContent = '' }
  form.onsubmit = event => {
    event.preventDefault()
    const [,,description,solve,suffix=''] = tools[select.selectedIndex]
    const result = solve(...Array.from(inputs.querySelectorAll('input'),field=>field.valueAsNumber))
    answer.textContent = Number.isFinite(result) ? description+' · '+result.toLocaleString(undefined,{maximumFractionDigits:2})+suffix : 'Check the amounts and percentages. Divisors and contribution per unit must be positive.'
  }
  setup()
}
