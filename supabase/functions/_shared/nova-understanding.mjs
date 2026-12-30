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
  if (q.length > 600) return null;
  if (/^(?:(?:nahi|nahin|nhi|yash|hi yash|hai yash)[ ,]+)*(?:niyam|niym|niyam ke baare mein|niyam ki baat)(?: (?:kya hai|batao|btao|samjhao|bola tha|kaha tha|puche the|बताओ|क्या है))?$/.test(q))
    return "Kis cheez ka niyam samjhaun — payment, discount, tax ya koi aur policy?";
  if (/^(?:नियम|नियम बताओ|नियम क्या है)$/.test(q)) return "किस विषय का नियम समझाऊँ — भुगतान, छूट या टैक्स?";
  if (/^(?:(?:na|nahi|nahin|main|mein|mai|ye|yeh|yah|wo|vo|is|iska|uska|to|toh)[ ,]+)*(?:amount|rakam|रकम)(?: (?:hai|h|tha|kitna hai|batao|matlab))?$/.test(q))
    return "Kis bill ya payment ki baat hai? Total chahiye ya baaki rakam?";
  const command = /\b(?:send|pay|delete|remove|approve|save|record|transfer|bhej\w*|bhijwa\w*|hata\w*|payment (?:(?:mat|na|nahi) )?(?:karo|karna)|badlo|banao|add|create)\b|भेज|करना|करो|हटाओ/.test(q);
  if (!command) return null;
  if (/\b(?:mat|nahi|nahin|nhi|dont|do not|never|hold off|don['’]t|not yet|na (?:bhej\w*|karo|karna))\b|(?:^|\s)(?:मत|नहीं|ना भेज)/.test(q))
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
