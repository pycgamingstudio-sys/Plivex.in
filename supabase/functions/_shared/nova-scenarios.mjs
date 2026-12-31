import {growthExperiment} from "./nova-growth-test.mjs";
// Read-only, explicit hypothetical inputs. No live ledger or currency inference.
const units = "(inr|gbp|usd|aed|cad|aud|sgd)";
const amount = "(\\d{1,9}(?:\\.\\d{1,2})?)";
const price = new RegExp("^"+units+" (?:price|selling price|daam) "+amount+" (?:cost|lagat) "+amount+" (?:discount|chhoot) (\\d{1,3}(?:\\.\\d{1,2})?)%$");
const cash = new RegExp("^"+units+" (?:cash|opening cash) "+amount+" (?:payments|dena) "+amount+" (?:collections|vasooli) "+amount+"[ /]+"+amount+"[ /]+"+amount+"$");
const claim = new RegExp("^"+units+" (?:reported|daava) "+amount+" (?:matched|bank matched) "+amount+" pending "+amount+"$");
const stock = /^(?:daily demand|roz bikri) (\d{1,6}) (?:lead time|delivery) (\d{1,4}) (?:days?|din) (?:buffer|safety stock) (\d{1,8}) (?:available|stock) (\d{1,8})$/;
const minor = value => Math.round(Number(value)*100);
export function scenarioReply(input) {
  const experiment=growthExperiment(input);
  if(experiment)return experiment;
  const q = String(input ?? "").normalize("NFKC").toLowerCase()
    .replace(/[०-९]/g,d=>String(d.charCodeAt(0)-2406)).replace(/\s+/g," ").trim()
    .replace(/^(?:nova |what if |agar |scenario: )+/,"").replace(/[?.!।]+$/,"")
    .replace(/[,;:]\s+/g," ").replace(/^₹\s*/,"inr ").replace(/^£\s*/,"gbp ");
  const hi = /\b(?:daam|lagat|chhoot|dena|vasooli|daava|roz|din)\b/.test(q);
  const label = hi ? "Aapke diye numbers par hisaab\n" : "Scenario using your figures\n";
  const s = stock.exec(q);
  if (s) {
    const [daily,days,buffer,available] = s.slice(1).map(Number);
    const point = daily*days+buffer;
    return label+(hi?"Reorder level ":"Reorder point ")+daily+" × "+days+" + "+buffer+" = "+point+
      (available <= point ? (hi?"\nOrder se pehle incoming stock aur reserved units check karein.":"\nCheck inbound orders and reservations before buying.")
        : (hi?"\nLevel se upar ":"\nUnits above threshold ")+(available-point));
  }
  const match = price.exec(q)||cash.exec(q)||claim.exec(q);
  if (!match) return null;
  const currency = match[1].toUpperCase();
  const money = n=>currency+" "+(n/100).toLocaleString(currency==="INR"?"en-IN":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2});
  const [a,b,c,d,e] = match.slice(2).map(minor);
  if (q.endsWith("%")) {
    if (c>10000 || !a) return hi?"Daam aur discount dobara check karein.":"Check the price and discount (0–100%).";
    const before=a-b, after=Math.round(a*(10000-c)/10000)-b;
    const heading=label+(hi?"Har unit ki bachat ":"Unit contribution ")+money(before)+" → "+money(after);
    if (after<=0) return heading+(hi?"\nIs rate par har unit ka contribution zero ya negative hai.":"\nEach unit contributes zero or less. Review the discount.");
    const extra = Math.ceil((before-after)*10000/after)/100;
    return heading+(hi?"\nPehle jaisa kul contribution rakhne ke liye extra sales volume ":"\nExtra unit volume to maintain contribution ")+extra+"%"+
      (hi?" (unit cost same rahe toh).":" (assuming unchanged variable cost).");
  }
  if (match.length===5) {
    const gap=a-b-c;
    return label+(gap<0?(hi?"Daave se zyada ":"Excess over claim "):(hi?"Abhi unexplained ":"Unexplained "))+money(Math.abs(gap))+
      (hi?"\nPending amount ko received na ginein. Same period ki receipt IDs aur duplicate entries check karein.":"\nPending is not settled. Check receipt IDs, duplicates and matching dates.");
  }
  const closes = [c,d,e].map(receipt=>a-b+receipt);
  return label+(hi?"Vasooli → closing cash":"Receipts → closing cash")+"\n"+
    [c,d,e].map((r,i)=>money(r)+" → "+money(closes[i])).join("\n")+
    (hi?"\nVasooli se pehle sab dena ho toh kami ":"\nShortfall if all payments precede receipts ")+money(Math.max(0,b-a));
}
