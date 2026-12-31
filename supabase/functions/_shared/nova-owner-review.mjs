// These routes only read existing server-authorized data. They never produce actions.
const number = x => Number.isSafeInteger(x) && x >= 0;
const normalize = text => String(text).toLowerCase().trim().replace(/^nova[, ]+/, "").replace(/\s+/g," ").replace(/[?.!।]+$/, "");

export function ownerIntent(text) {
  const q = normalize(text).replace(/[०-९]/g,d=>String(d.charCodeAt(0)-0x966));
  const hindi = /^(?:मेरे )?(?:मैनेजर|प्रबंधक|कर्मचारी|टीम|सीईओ) ने (?:बताया|कहा|बोला)(?: कि)?[,:]? (?:(?:सभी|सारे|सब) (?:काम|टास्क) (?:पूरे|खत्म|हो गए)(?: हो गए)?(?: हैं)?|(\d{1,6}) (लंबित|पेंडिंग|ओवरड्यू|बाकी) (?:काम|टास्क)(?: हैं| है)?)(?:,? (?:जांच करो|जाँच करो|सही है|क्या यह सही है|चेक करो))?$/.exec(q);
  if (hindi) return {kind:"work",lang:"hi",metric:hindi[2]==="ओवरड्यू"?"overdue":"open",claimed:Number(hindi[1]||0)};
  const hi = /[\u0900-\u097f]|\b(ka|ki|ke|ne|hai|hain|bola|kaha|batao|dikhao|karo|kaise|kitne|kya|nahi|sab|badhe|badhaun|badhaye|raha)\b/.test(q);
  const lang = hi ? "hi" : "en";
  const growthClaim = /^(?:(?:my |mere )?(?:manager|ceo|employee|team) (?:says|said|ne bola|ne kaha|bol raha hai|kehta hai)(?: ki| that)?[,:]? )?(?:pichle mahine |last month )?(?:sales|billing) (?:grew |increased |badhi )?(?:by )?(\d{1,4}(?:\.\d{1,2})?)%(?: badhi| badhi hai| badha| growth| up| last month)?(?:,? (?:verify|check karo|sahi hai|kya ye sach hai))?$/.exec(q);
  if (growthClaim && /last month|pichle mahine/.test(q)) return {kind:"growth",lang,percent:Number(growthClaim[1])};
  if (/^(?:team workload|team status|team ka workload|team ke pending tasks|employee workload|kis ke kitne tasks pending hain|team ke overdue tasks|टीम का काम)(?: dikhao| batao)?$/.test(q))
    return {kind:"work",lang};
  if (/^(?:growth plan|growth tips|sales growth|business growth|how (?:do|can) i grow (?:my )?(?:business|sales)|(?:business|sales) (?:ki growth |growth )?kaise (?:badhe|badhaun|badhaye)|business growth tips do|growth plan banao|सेल्स कैसे बढ़ाएं)$/.test(q))
    return {kind:"growth",lang};
  const claim = /^(?:(?:my |mere )?(?:manager|employee|ceo|team|staff) (?:says|said|reported|ne bola|ne kaha|bol raha hai|kehta hai)(?: ki| that)?[,:]? )?(?:(?:sab|saare|all) (?:tasks|kaam) (?:done|complete|completed|are done|are complete|ho gaye)(?: hai| hain)?|(\d{1,6}) (pending|overdue|open) tasks?(?: hai| hain)?|(?:koi )?(?:pending|overdue) task nahi hai)(?:,? (?:check karo|verify|verify karo|is this true|kya ye sach hai|sahi hai))?$/.exec(q);
  if (claim) return {kind:"work",lang,metric:q.includes("overdue")?"overdue":"open",claimed:Number(claim[1]||0)};
  return null;
}

export function workloadReview(payload, intent) {
  const hi = intent.lang === "hi";
  const none = hi ? "Team ke tasks verify nahi ho paaye. Isse kaam complete hona confirm nahi hota." : "I could not verify this workload. Completion remains unconfirmed.";
  const rows = payload?.data?.workload;
  if (payload?.ok !== true || !Array.isArray(rows) || !rows.length) return none;
  const seen = new Set();
  let open = 0, overdue = 0, doing = 0;
  for (const r of rows) {
    if (!r?.user_id || seen.has(r.user_id) || ![r.open_tasks,r.doing_tasks,r.overdue_tasks].every(number)
        || Math.max(r.doing_tasks,r.overdue_tasks) > r.open_tasks) return none;
    seen.add(r.user_id);
    open += r.open_tasks; overdue += r.overdue_tasks; doing += r.doing_tasks;
  }
  const lines = [hi ? "Plivex Tasks · aapko dikhne wale active members " + rows.length : "Plivex Tasks · visible active members " + rows.length];
  if (intent.metric) {
    const actual = intent.metric === "open" ? open : overdue;
    lines.push((hi ? "Daava " : "Claim ") + intent.claimed + " " + intent.metric + " · " + (hi ? "records mein " : "recorded ") + actual);
    lines.push(actual === intent.claimed ? (hi ? "Visible records se match hai." : "Matches the visible records.") :
      (hi ? "Farq mila. Report ka time aur scope confirm karein. Isse jhooth bolna sabit nahi hota." : "Mismatch. Check reporting time and scope before drawing conclusions about intent."));
  }
  lines.push("Open " + open + " · In progress " + doing + " · Overdue " + overdue);
  const active = rows.filter(r => r.open_tasks).sort((a,b) => b.overdue_tasks-a.overdue_tasks || b.open_tasks-a.open_tasks);
  for (const r of active.slice(0,8)) {
    const label = String(r.name || "Member").replace(/[^\p{L}\p{M}\p{N} .'-]/gu,"").slice(0,55);
    lines.push(label + " · " + r.open_tasks + " open · " + r.overdue_tasks + " overdue");
  }
  if (active.length > 8) lines.push(hi ? "Sirf pehle 8 members dikhaye hain." : "Showing the first 8 with open tasks.");
  if (overdue) lines.push(hi ? "Aaj har overdue task ka blocker aur revised date poochhein." : "Ask for the blocker and revised due date on each overdue task today.");
  else lines.push(hi ? "Completed kaam ki delivery aur acceptance alag se check karein." : "Check delivery and acceptance separately from task status.");
  return lines.join("\n");
}

function previousMonth(date, offset) {
  return new Date(Date.UTC(+date.slice(0,4), +date.slice(5,7)-1-offset,1)).toISOString().slice(0,7);
}

export function growthReview(snapshot, lang, percent) {
  const hi = lang === "hi";
  const missing = hi ? "Do poore mahino ki matching billing verify nahi hui. Har currency ke liye invoice count aur billed total alag chahiye." : "I need verified invoice counts and totals in the same currency for the last two complete months.";
  const rows = snapshot?.sales?.monthly;
  const date = snapshot?.as_of_date;
  if (snapshot?.verified !== true || snapshot.ok !== true || !Array.isArray(rows) ||
      !/^20\d\d-(0[1-9]|1[0-2])-\d\d$/.test(date)) return missing;
  const before = previousMonth(date,2), after = previousMonth(date,1);
  const lines = [(hi ? "Invoice billing " : "Invoiced sales ") + before + " → " + after];
  const currencies = new Set(rows.filter(r=>[before,after].includes(r?.month?.slice?.(0,7))).map(r=>r.currency));
  let compared = false;
  for (const currency of currencies) {
    if (!/^(INR|USD|GBP|CAD|AUD|SGD|AED)$/.test(currency)) continue;
    const pair = [before,after].map(month => rows.filter(r=>r?.currency === currency && r.month?.slice?.(0,7) === month));
    if (!pair.every(group => group.length === 1 && number(group[0].sales_minor) && number(group[0].invoice_count) && group[0].invoice_count > 0)) {
      lines.push(currency + (hi ? " · comparison available nahi hai" : " · incomplete comparison"));
      continue;
    }
    compared = true;
    const [a,b] = pair.map(g=>g[0]);
    const money = minor => (minor/100).toLocaleString(currency==="INR"?"en-IN":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2});
    const change = a.sales_minor ? " (" + ((b.sales_minor / a.sales_minor - 1)*100).toFixed(2) + "%)" : "";
    if (percent !== undefined) {
      if (!a.sales_minor) lines.push(hi ? "Pehle mahine ki billing zero hai. Growth % verify nahi ho sakta." : "A zero baseline makes percentage growth undefined.");
      else {
        const match = Math.round((b.sales_minor/a.sales_minor-1)*10000) === Math.round(percent*100);
        lines.push((hi ? "Daava " : "Claim ") + percent + "% · " + currency + " · " +
          (match ? (hi ? "billing se match hai" : "matches invoiced sales") :
          (hi ? "match nahi hua. Dates aur report ka scope milayein." : "does not match. Compare dates and report scope.")));
      }
    }
    const avgA = a.sales_minor/a.invoice_count, avgB = b.sales_minor/b.invoice_count;
    lines.push(currency + " " + money(a.sales_minor) + " → " + money(b.sales_minor) + change,
      "Invoices " + a.invoice_count + " → " + b.invoice_count + " · Avg " + currency + " " + money(avgA) + " → " + money(avgB));
    if (b.invoice_count < a.invoice_count) lines.push(hi ?
      "Invoice count gira. 7 din tak 10 purane buyers ke repeat orders check karein. Replies aur paid orders alag track karein." :
      "Fewer invoices. Review 10 past buyers for repeat orders over 7 days. Track replies and paid orders separately.");
    if (avgB < avgA) lines.push(hi ?
      "Average bill gira. Agle 10 quotes mein optional bundle test karein. Conversion aur gross margin compare karein." :
      "Average invoice fell. Test an optional bundle on 10 quotes and compare conversion and gross margin.");
    if (avgB >= avgA && b.invoice_count >= a.invoice_count) lines.push(hi ?
      "Pehle top products ka margin aur payment delay check karein. Phir 7 din ka repeat-order test karein." :
      "Check margins and collection delays on top products before a 7-day repeat-order test.");
  }
  if (!compared) return missing;
  lines.push(hi ? "Billing se profit ya cash collection confirm nahi hota." : "Billing alone does not establish profit or cash collected.");
  return lines.join("\n");
}
