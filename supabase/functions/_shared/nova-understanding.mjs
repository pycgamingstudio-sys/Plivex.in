import {needsAmountClarification} from "./assistant-intent-planner.mjs";
// Match complete requests only. Never substitute an entity or infer consent.
export const conversationRules = [
  "Read the entire utterance. A salutation is not the request. Niyam/नियम means rule, not a person's name. Never infer a greeting from the profile name.",
  "Distinguish polite 'bhejna na' from prohibitive 'na bhejna'. Respect corrections and negation per clause. Answer independent read questions. Never propose prohibited actions.",
  "If a spoken name, currency, amount, local date or recipient is unclear, ask one specific clarification. Keep hypotheses separate from recorded events. Never claim an earlier send was cancelled without evidence.",
  "For an owner's decision, lead with the decision, cite available source, period and currency, separate verified figures from assumptions, and give one measurable next step. Never infer dishonesty from missing records."
].join(" ");

export function pauseReply(input) {
  const q = String(input ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim()
    .replace(/^(?:(?:nova|bhai|please|hi|hello|hey|namaste|नमस्ते)[, !]+)+/u,"").replace(/[?!.।…]+$/,"").trim();
  if (/\b(?:expense|kharcha|kharch|pay|payment|amount|rakam|transfer)\b|खर्च|भुगतान|रकम/.test(q) &&
      (/\b(?:add|create|save|record|transfer|pay|bhej\w*|karo|karna|jodo|banao|badlo)\b|दर्ज|बनाओ|करो|भेज/.test(q) ||
       /^(?:expense|kharcha|amount|payment|rakam|रकम|खर्च)\s*[:=]?\s*[₹£$€\d०-९]/.test(q)) &&
      needsAmountClarification(q) && !/\b(?:compare|difference|farq|antar|scenario|what if|kitna|kitne|how much)\b/.test(q))
    return /\b(?:liye|jagah|nahi|nahin|nhi|aur|kharcha|karo|rakam)\b|[\u0900-\u097f]/.test(q)
      ? "Ek naye message mein final amount, currency aur party saath likhein. Abhi koi draft nahi bana."
      : "Please restate the request with one final amount, currency and party. No draft was created.";
  if (/^(?:(?:nahi|nahin|nhi|yash|hi yash|hai yash)[ ,]+)*(?:niyam|niym|niyam ke baare mein|niyam ki baat)(?: (?:kya hai|batao|btao|samjhao|bola tha|kaha tha|puche the|बताओ|क्या है))?$/.test(q))
    return "Kis cheez ka niyam samjhaun — payment, discount, tax ya koi aur policy?";
  if (/^(?:नियम|नियम बताओ|नियम क्या है)$/.test(q)) return "किस विषय का नियम समझाऊँ — भुगतान, छूट या टैक्स?";
  if (/^(?:(?:na|nahi|nahin|main|mein|mai|ye|yeh|yah|wo|vo|is|iska|uska|to|toh)[ ,]+)*(?:amount|rakam|रकम)(?: (?:hai|h|tha|kitna hai|batao|matlab))?$/.test(q))
    return "Kis bill ya payment ki baat hai? Total chahiye ya baaki rakam?";
  const delivery = /\b(?:send|forward|share|mail|email|pay|transfer|bhej\w*|bhijwa\w*)\b|भेज|भिजवा|फॉरवर्ड|शेयर|भुगतान/.test(q);
  if (delivery && /\b(?:instead of|i meant|wrong recipient|wrong number|ki jagah|ke bajay|not to|or to)\b|की जगह|के बजाय|गलत नंबर/.test(q))
    return /[\u0900-\u097f]|\b(?:jagah|bajay|bhej\w*)\b/.test(q)
      ? "Final recipient ka naam aur contact dobara confirm karein. Koi naya action nahi liya."
      : "Confirm the final recipient and contact in a fresh request. I took no new action.";
  const command = delivery ||
    /\b(?:delete|remove|approve|save|record|hata\w*|badlo|banao|add|create|post|issue|cancel|refund|submit|assign|process|likho|jodo)\b|हटा|मिटा|बना[ओन]|दर्ज|जोड़|मंजूर|स्वीकृत|सेव|जारी|डिलीट/.test(q) ||
    /\b(?:mat|na|nahi|nahin|nhi|mt) (?:karo|karna)\b|(?:मत|नहीं|ना|न) कर/.test(q);
  if (!command) return null;
  if (/(?:^|[\s,])(?:मत|नहीं|नही|ना|न)(?=$|[\s,])|\b(?:stop|hold on|wait|ruk[o]?|rok do|mt|mat|nahi|nahin|nhi|dont|do not|never|hold off|don['’]t|not yet|na (?:kar\w*|dena|bhej\w*|share|send|pay|delete|forward))\b/.test(q))
    return /[\u0900-\u097f]|\b(?:mat|nahi|nahin|nhi|na)\b/.test(q)
      ? "Is message se koi naya action nahi liya. Pehle se scheduled kaam ka status alag se check karna hoga."
      : "I took no new action. Any earlier scheduled action still needs a separate status check.";
  if (/\b(?:sorry|i mean|mera matlab|actually|instead)\b/.test(q) && /[0-9०-९]|\b(?:lakh|crore|hazaar|hazar|thousand)\b/.test(q))
    return /\b(?:bhej\w*|karo|matlab|hazaar|hazar)\b/.test(q)
      ? "Final amount aur currency ek baar likhein. Abhi koi naya action nahi liya."
      : "Please confirm the final amount and currency. I took no new action.";
  return null;
}

export function isQuestion(text) {
  return /[?？]|\b(?:how|what|why|who|when|where|which|kya|kitn[aei]|kab|kyu[n]?|kaise|batao|dikhao|niyam|status|rules?|policy|balance|due|pending|received)\b|कितन|कब|क्या|नियम|बताओ|दिखाओ/i.test(text);
}
