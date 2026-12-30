// Closed read grammar: no action creation, no inference from previous claims.
export function dueQuestion(input) {
  const q=String(input??"").normalize("NFKC").toLowerCase()
    .replace(/[०-९]/g,d=>String(d.charCodeAt(0)-2406))
    .replace(/\s+/g," ").trim().replace(/^nova[, ]+/,"").replace(/[?.!।]+$/,"");
  const en=/^(?:(?:show |how many )?invoices? (?:are )?due (?:in |over )?(?:the )?(?:next )?(7|30|90) days|(?:invoice )?due calendar)$/.exec(q);
  const hi=/^(?:(?:agle |अगले )?(7|30|90) (?:din|दिन|dinon|दिनों) (?:me|mein|में) (?:kitne |कितने )?(?:invoice[s]?|बिल|इनवॉइस) (?:due|ड्यू) (?:hai|hain|हैं)|invoice due calendar dikhao)$/.exec(q);
  if(en||hi)return {hi:!!hi,days:Number((hi||en)[1]||0)};
  const claim=/^(?:my |mere )?manager (says|said|ne bola|ne kaha|bol raha hai)(?: ki| that)?[,:]? (no|zero|koi|\d{1,6}) (overdue|pending|open) invoices?( nahi)?(?: hai| hain)?(?:,? (?:verify|check karo|sahi hai))?$/.exec(q);
  if(!claim || (claim[2]==="koi")!==!!claim[4])return null;
  return {hi:!claim[1].startsWith("s"),metric:claim[3]==="overdue"?"late":"open",count:Number(claim[2])||0};
}

export function validDueSnapshot(data) {
  if(!data || !["admin","manager","accountant"].includes(data.role) ||
      !/^[A-Z]{3}$/.test(data.currency) || !/^20\d\d-\d\d-\d\d$/.test(data.asOf))return false;
  const {open,late,undated,d7,d30,d90}=data;
  if(![open,late,undated,d7,d30,d90].every(x=>Number.isSafeInteger(x)&&x>=0) ||
      d7>d30||d30>d90||late+undated+d90>open)return false;
  return true;
}

export function dueAnswer(q,data) {
  const hi=q.hi;
  const missing=hi?"Invoice records verify nahi hue. Isse zero due confirm nahi hota.":"I could not verify the invoice records. The count is unknown.";
  if(!validDueSnapshot(data))return missing;
  const {late,undated}=data;
  const lines=["Plivex · "+data.currency+" · "+data.asOf];
  if(q.metric){
    const actual=data[q.metric], gap=actual-q.count;
    lines.push((q.metric==="late"?"Overdue":"Open")+(hi?" · daava ":" · claimed ")+q.count+
      (hi?" · record ":" · recorded ")+actual+(hi?" · farq ":" · difference ")+(gap>0?"+":"")+gap);
    lines.push(gap?(hi?"Payment entries, cancellations aur cutoff date milayein.":"Compare payment entries, cancellations and cutoff dates."):
      (hi?"Ginti match hui. Bank settlement alag se check karein.":"Counts agree. Bank settlement needs a separate check."));
  } else {
    for(const day of q.days?[q.days]:[7,30,90])
      lines.push((hi?"Aaj se ":"From today · ")+day+(hi?" din mein due ":" days · due ")+data["d"+day]);
    if(!q.days)lines.push(hi?"Ye cumulative ginti hai, inhe jodein nahi.":"Cumulative windows. Do not add these counts.");
    lines.push("Overdue "+late);
  }
  if(undated)lines.push((hi?"Due date missing ":"Missing due date ")+undated);
  lines.push(hi?"Sirf is currency ke issued invoices. Collection ki guarantee nahi.":"Issued invoices in this currency only. Due does not mean collected.");
  return lines.join("\n");
}
