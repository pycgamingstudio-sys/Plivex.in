// All supported workspace currencies have two decimal places. Only compare
// a complete, independently extracted breakdown, never fill missing fields.
function cents(value) {
  if(typeof value!=="number" || value<0 || value>=1e10 || !Number.isFinite(value))return null;
  const result=Math.round(value*100);
  return Math.abs(value*100-result)<0.0001?result:null;
}
export function checkDocumentTotal(raw) {
  if(raw?.kind!=="supplier_bill"||!raw.breakdown)return {status:"unverified"};
  const {lines,tax,shipping,discount}=raw.breakdown;
  if(!Array.isArray(lines)||!lines.length||lines.length>8)return {status:"incomplete"};
  const amounts=[tax,shipping,discount,raw.amount].map(cents);
  if(amounts.includes(null))return {status:"incomplete"};
  let sum=0;
  for(const line of lines){
    const price=cents(line?.price);
    if(price===null||!Number.isSafeInteger(line?.quantity)||line.quantity<=0||line.quantity>1000000)return {status:"incomplete"};
    sum+=price*line.quantity;
    if(!Number.isSafeInteger(sum)||sum>=1e12)return {status:"incomplete"};
  }
  const calculated=sum+amounts[0]+amounts[1]-amounts[2];
  if(calculated<0)return {status:"incomplete"};
  return {status:calculated===amounts[3]?"match":"mismatch",expected:calculated,printed:amounts[3]};
}
export function documentWarning(result,currency) {
  if(result?.status==="incomplete")return "The bill breakdown is incomplete. Check the original before creating a draft.";
  if(result?.status!=="mismatch")return "";
  if(!/^(INR|USD|GBP|CAD|AUD|AED|SGD)$/.test(currency))return "Bill totals disagree. Check the original amount and currency.";
  const money=n=>currency+" "+(n/100).toFixed(2);
  return "Bill totals disagree. Extracted total "+money(result.printed)+", calculated "+money(result.expected)+
    ", difference "+money(Math.abs(result.printed-result.expected))+". Check line items, tax, delivery and discount. No draft created.";
}
