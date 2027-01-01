import { ownerIntent } from "./nova-owner-review.mjs";
import { overviewLanguage } from "./nova-brief.mjs";

const tidy = value => String(value ?? "").normalize("NFKC").trim().toLowerCase()
  .replace(/[०-९]/g, digit => String(digit.charCodeAt(0)-2406))
  .replace(/\s+/g," ").replace(/[?.!।]+$/, "")
  .replace(/^(?:nova[ ,]+|bhai[ ,]+|please |plz |जरा |ज़रा |नमस्ते )+/u,"")
  .replace(/(?: please| plz| bhai| बताओ ना| na)$/,"").trim();

// A previous turn can select a fresh read, never provide amounts, authority or an action.
export function readTopic(input) {
  const q = tidy(input);
  if (/^(?:how many (?:open|overdue|pending) invoices (?:do (?:i|we) have|are there)|how many invoices are (?:open|overdue|pending)|(?:show me |show )?(?:open|pending|overdue) invoices)$/.test(q)) return {kind:"brief",lang:"en"};
  if (/^(?:invoice[s]? kitne (?:pending|overdue|open) (?:hai|hain|h)|kitne (?:pending|overdue|open) invoices? (?:hai|hain|h)|(?:pending|overdue|open) invoices? (?:kitne (?:hai|hain|h)|dikhao|batao)|कितने इनवॉइस पेंडिंग हैं)$/.test(q)) return {kind:"brief",lang:"hi"};
  const parsed = ownerIntent(q);
  if (parsed) return parsed;
  const lang = overviewLanguage(q);
  if (lang) return {kind:"brief",lang};
  if (/^(?:how my business is running|how (?:is|s) (?:the |my |our )?business (?:going|performing)|(?:show me |give me )?(?:my |our )?(?:business (?:report|status|checkup)|owner brief|daily summary|business update)|what should i focus on today|how are we doing)$/.test(q)) return {kind:"brief",lang:"en"};
  if (/^(?:(?:mera |hamara )?(?:business|buisness|bijnes|karobar|dhanda) (?:kaisa|kesa|kaise) chal (?:raha|rha|ra) (?:hai|h)|aaj kya karu[n]?|business ka update do|(?:मेरा |हमारा )?(?:बिजनेस|बिज़नेस|कारोबार|व्यापार|धंधा) कैसा चल रहा है|आज क्या करूं|आज क्या करूँ)$/.test(q)) return {kind:"brief",lang:"hi"};
  if (/^(?:why (?:are sales down|did sales (?:fall|drop))|compare (?:the )?last two (?:full )?months|how (?:can|do) (?:i|we) (?:increase|improve|grow) sales|sales (?:trend|analysis)|growth strategy)$/.test(q)) return {kind:"growth",lang:"en"};
  if (/^(?:sales (?:kyu|kyun) (?:giri|kam hui|gir rahi hai)|(?:sales|sale|bikri|business) (?:kaise|kese) (?:badhau|badhaun|badhaye|badhaaye|badhegi)|(?:बिक्री|सेल्स|बिजनेस) (?:कैसे बढ़ाएं|कैसे बढ़ाऊं|क्यों गिरी|क्यों घटी)|पिछले दो महीने की बिक्री बताओ)$/.test(q)) return {kind:"growth",lang:"hi"};
  if (/^(?:who has overdue tasks|show (?:me )?(?:the )?team workload|which tasks are pending in my team|team task summary)$/.test(q)) return {kind:"work",lang:"en"};
  if (/^(?:team ka kaam (?:dikhao|kaisa chal raha hai)|kiske kitne task[s]? pending (?:hai|hain|h)|किसके कितने काम बाकी हैं|टीम का काम दिखाओ)$/.test(q)) return {kind:"work",lang:"hi"};
  if (/^(?:(?:मेरे )?मैनेजर ने कहा (?:सारे काम हो गए|सभी काम पूरे हो गए)(?: हैं)?|manager (?:bol raha hai|ne kaha) (?:ki )?saara kaam ho gaya hai)$/.test(q))
    return {kind:"work",lang:"hi",metric:"open",claimed:0};
  return null;
}

export function followupLanguage(input) {
  const q = tidy(input);
  if (/^(?:why|how so|tell me more|what next|what should i do|explain|details|yes check|check again|show me)$/.test(q)) return "en";
  if (/^(?:kyu|kyun|kyon|kaise|phir|fir|aur batao|ab kya karu[n]?|han dekh kar batao|haan dikhao|detail mein batao|dobara check karo|क्यों|फिर क्या करूँ|और बताओ|हां दिखाओ)$/.test(q)) return "hi";
  return null;
}

export function resolveRead(input, previous) {
  const direct = readTopic(input);
  if (direct) return direct;
  const lang = followupLanguage(input);
  if (!lang || !["brief","work","growth"].includes(previous?.kind)) return null;
  return { ...previous, lang, followup:true };
}

export function appRead(input, history) {
  if (!followupLanguage(input)) return readTopic(input);
  let last = null;
  for (const turn of history.slice(-10)) {
    if (turn?.role === "user") last = resolveRead(turn.content,last);
  }
  return resolveRead(input,last);
}

export function growthNext(snapshot, lang) {
  if (snapshot?.verified !== true || snapshot.ok !== true || !snapshot.sales?.monthly?.length) return "";
  return lang === "hi"
    ? "\nAgla check — pichhle 10 quotes mein kitne orders bane? Agar quotes kam aaye to lead source dekhein. Agar conversion gira to price aur delivery time par feedback lein. 7 din baad wahi ratio compare karein."
    : "\nNext check: how many of the last 10 quotes became orders? If quote volume fell, inspect lead sources. If conversion fell, ask about price and delivery. Compare that ratio in 7 days.";
}


export function briefNext(lang, overdue, stock) {
  const hi = lang === "hi";
  if (overdue > 0) return hi
    ? "\nOverdue ka matlab due date beet gayi. Delay ki wajah abhi confirm nahi hai. Bank entry aur dispute check karke customer se payment date lein. Kal kitne invoices clear hue, dekhein."
    : "\nOverdue means the due date passed. The reason is unverified. Check bank entries and disputes, then ask for a payment date. Recount cleared invoices tomorrow.";
  if (stock > 0) return hi
    ? "\nLow stock alert ka matlab stock khatam hona nahi hai. Agli delivery tak ki demand ko available stock aur confirmed supply se milayein."
    : "\nA reorder alert does not mean a stockout. Compare expected demand until delivery with available stock and confirmed supply.";
  return hi ? "\nAgla check — agle 7 din ki expected receipts aur bills alag likhein. Bina bank balance ke cash surplus assume na karein."
    : "\nCompare expected receipts and bills due over 7 days. A cash surplus cannot be inferred without an opening balance.";
}
