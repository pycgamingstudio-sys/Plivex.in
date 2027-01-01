const amountOf=(value)=>Number.isFinite(Number(value))?Number(value):0;
const dateOf=(value)=>String(value||"").slice(0,10);
const monthOf=(value)=>dateOf(value).slice(0,7);
const validMonth=(value)=>/^\d{4}-\d{2}$/.test(value);
const round2=(value)=>Math.round((value+Number.EPSILON)*100)/100;

export function buildCustomBusinessReport({invoices=[],expenses=[],metric="revenue",groupBy="month",currency="INR",isPaid=()=>false}={}){
  const buckets=new Map();
  const add=(key,amount,count=1)=>{const row=buckets.get(key)||{label:key,amount:0,records:0};row.amount+=amount;row.records+=count;buckets.set(key,row);};
  const validInvoices=(Array.isArray(invoices)?invoices:[]).filter(x=>String(x.currency||"").toUpperCase()===currency&&!["draft","cancelled","canceled","void"].includes(String(x.status||"").toLowerCase()));
  const validExpenses=(Array.isArray(expenses)?expenses:[]).filter(x=>String(x.currencyCode||"").toUpperCase()===currency);
  if(metric==="operating_difference"){
    const monthly=new Map();
    for(const invoice of validInvoices){const month=monthOf(invoice.issueDate);if(!validMonth(month))continue;const row=monthly.get(month)||{sales:0,expenses:0,records:0};row.sales+=amountOf(invoice.total);row.records+=1;monthly.set(month,row);}
    for(const expense of validExpenses){const month=monthOf(expense.date);if(!validMonth(month))continue;const row=monthly.get(month)||{sales:0,expenses:0,records:0};row.expenses+=amountOf(expense.amount);row.records+=1;monthly.set(month,row);}
    return [...monthly.entries()].map(([label,row])=>({label,amount:round2(row.sales-row.expenses),records:row.records,currency})).sort((a,b)=>a.label.localeCompare(b.label));
  }
  if(metric==="expenses"){
    for(const expense of validExpenses){
      const key=groupBy==="month"?monthOf(expense.date):groupBy==="party"?String(expense.vendor||"Unspecified vendor"):String(expense.category||expense.categoryName||"Uncategorised");
      if(key)add(key,amountOf(expense.amount));
    }
  }else{
    for(const invoice of validInvoices){
      const paid=Boolean(isPaid(invoice));
      const total=amountOf(invoice.total);
      const recordedPaid=amountOf(invoice.amountPaid??invoice.amount_paid);
      const paidAmount=Math.min(total,Math.max(0,recordedPaid||(paid?total:0)));
      if(metric==="collected"&&paidAmount<=0)continue;
      if(metric==="outstanding"&&paidAmount>=total)continue;
      const amount=metric==="outstanding"?Math.max(0,total-paidAmount):metric==="collected"?paidAmount:total;
      const key=groupBy==="month"?monthOf(invoice.issueDate):String(invoice.clientName||invoice.client_name||"Unspecified customer");
      if(key)add(key,amount);
    }
  }
  const rows=[...buckets.values()].map(row=>({...row,amount:round2(row.amount),currency}));
  return rows.sort((a,b)=>groupBy==="month"?a.label.localeCompare(b.label):b.amount-a.amount).slice(0,100);
}

export function buildCashflowForecast({invoices=[],expenses=[],currency="INR",asOf=new Date().toISOString().slice(0,10),isPaid=()=>false,months=3}={}){
  const base=new Date(asOf+"T00:00:00.000Z");
  const periods=Array.from({length:Math.max(1,Math.min(6,months))},(_,index)=>{
    const date=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+index,1));
    return {key:date.toISOString().slice(0,7),label:date.toLocaleDateString("en",{month:"short",year:"numeric",timeZone:"UTC"}),expectedInflows:0,projectedExpenses:0,receivableCount:0};
  });
  const byMonth=new Map(periods.map(row=>[row.key,row]));
  const validInvoices=(Array.isArray(invoices)?invoices:[]).filter(x=>String(x.currency||"").toUpperCase()===currency&&!["draft","cancelled","canceled","void"].includes(String(x.status||"").toLowerCase()));
  for(const invoice of validInvoices){
    if(isPaid(invoice))continue;
    const total=amountOf(invoice.total);
    const recordedPaid=amountOf(invoice.amountPaid??invoice.amount_paid);
    const paidAmount=Math.min(total,Math.max(0,recordedPaid||(isPaid(invoice)?total:0)));
    const balance=Math.max(0,total-paidAmount);
    if(!balance)continue;
    const due=dateOf(invoice.dueDate||invoice.due_date);
    if(!validMonth(monthOf(due))||due.length!==10)continue;
    const key=due<=asOf?periods[0].key:monthOf(due);
    const row=byMonth.get(key);
    if(row){row.expectedInflows+=balance;row.receivableCount+=1;}
  }
  const priorMonths=Array.from({length:3},(_,index)=>{
    const date=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()-(index+1),1));
    return date.toISOString().slice(0,7);
  });
  const expensesByMonth=new Map(priorMonths.map(key=>[key,0]));
  for(const expense of Array.isArray(expenses)?expenses:[]){
    if(String(expense.currencyCode||"").toUpperCase()!==currency)continue;
    const key=monthOf(expense.date);
    if(expensesByMonth.has(key))expensesByMonth.set(key,expensesByMonth.get(key)+amountOf(expense.amount));
  }
  const averageMonthlyExpense=round2([...expensesByMonth.values()].reduce((sum,value)=>sum+value,0)/3);
  return periods.map(row=>({
    ...row,expectedInflows:round2(row.expectedInflows),projectedExpenses:averageMonthlyExpense,
    netCashflow:round2(row.expectedInflows-averageMonthlyExpense),currency
  }));
}

export function buildSalesTrend({invoices=[],expenses=[],currency="INR",asOf=new Date().toISOString().slice(0,10),isPaid=()=>false,months=6}={}){
  const base=new Date(asOf+"T00:00:00.000Z");
  const periods=Array.from({length:Math.max(1,Math.min(12,months))},(_,index)=>{
    const date=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()-(months-1-index),1));
    return {key:date.toISOString().slice(0,7),sales:0,expenses:0};
  });
  const byMonth=new Map(periods.map(row=>[row.key,row]));
  for(const invoice of Array.isArray(invoices)?invoices:[]){
    if(String(invoice.currency||"").toUpperCase()!==currency||["draft","cancelled","canceled","void"].includes(String(invoice.status||"").toLowerCase()))continue;
    const row=byMonth.get(monthOf(invoice.issueDate));if(row)row.sales+=amountOf(invoice.total);
  }
  for(const expense of Array.isArray(expenses)?expenses:[]){
    if(String(expense.currencyCode||"").toUpperCase()!==currency)continue;
    const row=byMonth.get(monthOf(expense.date));if(row)row.expenses+=amountOf(expense.amount);
  }
  return periods.map((row,index)=>({
    ...row,sales:round2(row.sales),expenses:round2(row.expenses),difference:round2(row.sales-row.expenses),
    previousSales:index?round2(periods[index-1].sales):0,
    growthPercent:index&&periods[index-1].sales?round2((row.sales-periods[index-1].sales)/periods[index-1].sales*100):null,
    currency
  }));
}


const clampScore=(value)=>Math.max(0,Math.min(100,Math.round(value)));
const validFinancialRows=(rows,currency,statusField="status")=>(Array.isArray(rows)?rows:[]).filter(row=>
  String(row?.currency||row?.currency_code||row?.currencyCode||"").toUpperCase()===currency
  && !["draft","cancelled","canceled","void"].includes(String(row?.[statusField]||"").toLowerCase())
);

/**
 * Transparent, currency-scoped operational health indicators. This is a
 * decision-support summary, not an accounting balance or a credit score.
 */
export function buildBusinessHealthScore({
  invoices=[],expenses=[],stock=[],currency="INR",asOf=new Date().toISOString().slice(0,10),isPaid=()=>false
}={}) {
  const code=String(currency||"").toUpperCase();
  if(!/^[A-Z]{3}$/.test(code))return {score:null,currency:code,dimensions:[],reason:"valid_currency_required"};
  const validInvoices=validFinancialRows(invoices,code).filter(x=>x.is_draft!==true);
  const validExpenses=validFinancialRows(expenses,code);
  const dimensions=[];
  const totalInvoiced=validInvoices.reduce((sum,x)=>sum+Math.max(0,amountOf(x.total)),0);
  const collected=validInvoices.reduce((sum,x)=>{
    const paid=amountOf(x.amountPaid??x.amount_paid);
    return sum+Math.min(Math.max(0,amountOf(x.total)),Math.max(0,paid||(isPaid(x)?amountOf(x.total):0)));
  },0);
  const outstanding=Math.max(0,totalInvoiced-collected);
  const overdue=validInvoices.reduce((sum,x)=>{
    const total=Math.max(0,amountOf(x.total));
    const paid=Math.min(total,Math.max(0,amountOf(x.amountPaid??x.amount_paid)||(isPaid(x)?total:0)));
    const due=dateOf(x.dueDate||x.due_date);
    return /^\d{4}-\d{2}-\d{2}$/.test(due)&&due<asOf?sum+Math.max(0,total-paid):sum;
  },0);
  if(totalInvoiced>0){
    dimensions.push({key:"collections",label:"Collections",score:clampScore(collected/totalInvoiced*100),weight:30,detail:{collected:round2(collected),invoiced:round2(totalInvoiced)}});
    dimensions.push({key:"overdue_receivables",label:"Overdue receivables",score:clampScore((1-(outstanding?overdue/outstanding:0))*100),weight:30,detail:{overdue:round2(overdue),outstanding:round2(outstanding)}});
  }
  const stockRows=Array.isArray(stock)?stock:[];
  if(stockRows.length){
    const low=stockRows.filter(x=>amountOf(x.quantity)<=Math.max(0,amountOf(x.low_stock))).length;
    dimensions.push({key:"inventory",label:"Inventory availability",score:clampScore((1-low/stockRows.length)*100),weight:20,detail:{lowStockItems:low,trackedItems:stockRows.length}});
  }
  if(totalInvoiced>0){
    const expenseTotal=validExpenses.reduce((sum,x)=>sum+Math.max(0,amountOf(x.amount)),0);
    const margin=(totalInvoiced-expenseTotal)/totalInvoiced;
    dimensions.push({key:"operating_margin",label:"Operating margin signal",score:clampScore((margin+0.1)/0.5*100),weight:20,detail:{invoiceTotal:round2(totalInvoiced),expenseTotal:round2(expenseTotal),marginPercent:round2(margin*100)}});
  }
  const weight=dimensions.reduce((sum,x)=>sum+x.weight,0);
  const score=weight?clampScore(dimensions.reduce((sum,x)=>sum+x.score*x.weight,0)/weight):null;
  return {
    score,currency:code,asOf,dimensions,
    counts:{invoices:validInvoices.length,expenses:validExpenses.length,stockItems:stockRows.length},
    caveat:"Operational indicators from loaded records only; not a statutory financial statement, forecast guarantee or substitute for ledger reconciliation."
  };
}

/** Flags review candidates only; never changes, deletes or blocks business records. */
export function buildInvoiceAuditFindings({invoices=[]}={}) {
  const rows=Array.isArray(invoices)?invoices:[];
  const active=rows.filter(x=>x?.is_draft!==true&&!["draft","cancelled","canceled","void"].includes(String(x?.status||"").toLowerCase()));
  const counts=new Map();
  for(const row of active){
    const key=String(row?.number||row?.invoice_number||"").trim().toLowerCase();
    if(key)counts.set(key,(counts.get(key)||0)+1);
  }
  const findings=[];
  for(const row of active){
    const id=String(row?.id||row?.number||"unknown");
    const number=String(row?.number||row?.invoice_number||"").trim().toLowerCase();
    const issue=dateOf(row?.issueDate||row?.issue_date);
    const due=dateOf(row?.dueDate||row?.due_date);
    if(number&&counts.get(number)>1)findings.push({id,code:"duplicate_invoice_number",severity:"high"});
    if(!String(row?.clientName||row?.client_name||"").trim())findings.push({id,code:"missing_customer",severity:"medium"});
    if(!/^\d{4}-\d{2}-\d{2}$/.test(issue))findings.push({id,code:"missing_or_invalid_issue_date",severity:"medium"});
    if(due&&issue&&due<issue)findings.push({id,code:"due_date_before_issue_date",severity:"medium"});
    if(Number(row?.total)<0)findings.push({id,code:"negative_invoice_total",severity:"high"});
  }
  return findings;
}

/** Groups exact expense duplicates for human review; no automatic deletion. */
export function buildExpenseDuplicateCandidates({expenses=[]}={}) {
  const groups=new Map();
  for(const row of Array.isArray(expenses)?expenses:[]){
    const vendor=String(row?.vendor||row?.vendor_name||"").trim().toLowerCase();
    const date=dateOf(row?.date);
    const amount=round2(amountOf(row?.amount));
    const currency=String(row?.currencyCode||row?.currency_code||"").trim().toUpperCase();
    if(!vendor||!date||!currency||amount<=0)continue;
    const key=[vendor,date,amount.toFixed(2),currency].join("|");
    const group=groups.get(key)||[];
    group.push(String(row?.id||""));
    groups.set(key,group);
  }
  return [...groups.entries()].filter(([,ids])=>ids.length>1).map(([fingerprint,ids])=>({
    fingerprint,expenseIds:ids,matchType:"exact_vendor_date_amount_currency",requiresHumanReview:true
  }));
}

/** Suggests reorder quantities from configured lead time and observed demand. */
export function buildInventoryReorderSuggestions({items=[],safetyStockDays=7}={}) {
  const buffer=Math.max(0,Math.min(90,amountOf(safetyStockDays)));
  return (Array.isArray(items)?items:[]).flatMap(item=>{
    const quantity=Math.max(0,amountOf(item?.quantity));
    const minimum=Math.max(0,amountOf(item?.low_stock));
    const dailyDemand=Math.max(0,amountOf(item?.average_daily_sales));
    const leadDays=Math.max(0,Math.min(180,amountOf(item?.lead_time_days)));
    const target=dailyDemand>0?Math.max(minimum,dailyDemand*(leadDays+buffer)):minimum;
    if(quantity>target)return [];
    return [{
      itemId:String(item?.id||""),name:String(item?.name||item?.description||"Unnamed item"),
      currentQuantity:round2(quantity),reorderThreshold:round2(target),
      suggestedQuantity:round2(Math.max(0,target*2-quantity)),
      unit:String(item?.unit||"").slice(0,24),
      reason:dailyDemand>0?"lead_time_plus_safety_stock":"configured_low_stock_threshold"
    }];
  });
}

export function reportCurrencyNotice(base, revenue, expenses) {
  const hasForeign = [revenue, expenses].some(group =>
    [...group.totals.keys()].some(currency => currency !== base)
  );
  const missing = revenue.unknownCurrencyCount + expenses.unknownCurrencyCount;
  const messages = [];
  if (hasForeign) {
    messages.push(`Totals are grouped by recorded currency. Operating difference uses only ${base} records. Other currencies are not converted.`);
  }
  if (missing) messages.push("Some records have no valid recorded currency.");
  return messages.join(" ");
}
