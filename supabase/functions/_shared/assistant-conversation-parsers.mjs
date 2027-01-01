import { normalizeBusinessDigits, parseBusinessAmount, needsAmountClarification } from "./assistant-intent-planner.mjs";
export const text = (value, max = 200) => String(value ?? "").trim().slice(0, max);
export const allowedCategories = ["Rent", "Raw Materials", "Utilities", "Salary", "Logistics", "Software", "Marketing", "Other"];

export function indiaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function captureField(source, pattern) {
  const match = source.match(pattern);
  return text(match?.[1], 160).replace(/[.,;:]+$/, "").trim();
}

function taskScopedUserTurns(history, commandPattern) {
  const turns = history
    .filter((item) => item?.role !== "assistant")
    .map((item) => text(item?.content, 1200))
    .filter(Boolean);
  let commandIndex = -1;
  for (let index = 0; index < turns.length; index += 1) {
    commandPattern.lastIndex = 0;
    if (commandPattern.test(turns[index])) commandIndex = index;
  }
  return commandIndex >= 0 ? turns.slice(commandIndex) : turns;
}

export function parseClientConversation(incoming) {
  const history = incoming.slice(-16);
  const userTurns = taskScopedUserTurns(history, /(?:\b(?:add|create|save|record|jod(?:o|na)?|bana(?:o|na)?|darj)\b[\s\S]{0,60}\b(?:client|customer|grahak)\b|\b(?:client|customer|grahak)\b[\s\S]{0,60}\b(?:add|create|save|record|jod(?:o|na)?|bana(?:o|na)?|darj)\b|ग्राहक[\s\S]{0,40}(?:जोड़ो|बनाओ|दर्ज करो))/i);
  const latest = userTurns[userTurns.length - 1] || "";
  const assistantTurns = history.filter((item) => item?.role === "assistant").map((item) => text(item?.content, 1200));
  const lastAssistant = assistantTurns[assistantTurns.length - 1] || "";
  const hadClientCommand = userTurns.some((value) => /(?:client|customer|grahak).{0,30}(?:add|create|jod|bana|darj)|(?:add|create|jod|bana|darj).{0,30}(?:client|customer|grahak)/i.test(value));
  const explicitNow = /(?:client|customer|grahak).{0,35}(?:add|create|jod|bana|darj)|(?:add|create|jod|bana|darj).{0,35}(?:client|customer|grahak)/i.test(latest);
  const awaitingName = /(?:kiska naam|client ka naam|customer ka naam|naam se client|client.*naam).{0,100}(?:bata|please|kiska|\?)/i.test(lastAssistant);
  if (!explicitNow && !(hadClientCommand && awaitingName)) return null;
  let name = "";
  if (explicitNow) {
    const m = latest.match(/(?:client|customer)(?:\s+ka)?\s+(?:naam|name)\s+(?:hai|is)\s+(.+?)(?=\s+(?:and|aur|expense|kharcha|invoice|bill)\b|[,;\n]|$)/i)
      || latest.match(/(?:add|create|jod(?:o)?|bana(?:o)?|darj)\s+(?:a\s+)?(?:client|customer)\s+(?:named\s+)?(.+?)(?=\s+(?:and|aur|expense|kharcha|invoice|bill)\b|[,;\n]|$)/i);
    name = text(m?.[1], 120);
    if (!name) {
      const genericName = latest.match(/\b(?:naam|name)\s+(?:hai|is)\s+([A-Za-z][A-Za-z .'-]{0,100}?)(?=\s+(?:and|aur|expense|kharcha|invoice|bill)\b|[,;\n]|$)/i);
      const hasExpenseRequest = /(?:expense|kharcha|kharch|खर्च)/i.test(latest);
      if (genericName && hasExpenseRequest) {
        return { pending: true, missingFields: ["name_role"] };
      }
      if (genericName) name = text(genericName[1], 120);
    }
  }
  if (!name && awaitingName) name = text(latest, 120);
  name = name.replace(/^(?:naam|name)\s+(?:hai|is)\s+/i, "").replace(/[.,;:]+$/, "").trim();
  if (!name || name.length > 120 || /^(?:haan|yes|ok|okay|nahi|no)$/i.test(name)) {
    return { pending: true, missingFields: ["client_name"] };
  }
  return { pending: false, action: { type: "create_client", payload: { name } }, reply: "Client draft ready: " + name + ". Review and confirm to save." };
}

export function parseInvoiceConversation(incoming, businessProfile = null) {
  const history = incoming.slice(-16);
  const userTurns = taskScopedUserTurns(history, /(?:\b(?:create|make|generate|prepare|bnao|banao|banana|banado)\b[\s\S]{0,80}\b(?:invoice|bill|billing)\b|\b(?:invoice|bill|billing)\b[\s\S]{0,80}\b(?:create|make|generate|prepare|bnao|banao|banana|banado)\b|(?:इनवॉइस|बिल)[\s\S]{0,40}(?:बनाओ|बना दो))/i);
  const combined = userTurns.join("\n");
  if (!/(?:invoice|inv[o]?ice|bill|billing|इ invoice|इनवॉइस|बिल)/i.test(combined) ||
      !/(?:bnao|banao|banana|banado|create|make|generate|prepare|बनाओ|बना दो)/i.test(combined)) return null;
  const currencyMatch = combined.match(/\b(INR|USD|EUR|GBP|AED|CAD|AUD|SGD)\b/i);
  const workspaceCountryCode = text(businessProfile?.country_code || "IN", 2).toUpperCase();
  const countryCurrency = { IN: "INR", US: "USD", GB: "GBP", AE: "AED", CA: "CAD", AU: "AUD", SG: "SGD" };
  const currency = currencyMatch ? currencyMatch[1].toUpperCase() : (countryCurrency[workspaceCountryCode] || "INR");
  const client = captureField(combined, /client(?:\s+ka)?\s+(?:naam|name)\s+(?:hai|is)\s+(.+?)(?=\s+(?:mera|my|issue|due|date|item|product|price|rate|quantity|qty)\b|[,;\n]|$)/i);
  const business = captureField(combined, /(?:mera|my)\s+(?:naam|name)\s+(?:hai|is)\s+(.+?)(?=\s+(?:issue|due|date|item|product|price|rate|quantity|qty)\b|[,;\n]|$)/i);
  const item = captureField(combined, /(?:item|product)\s+(?:hai|is)\s+(.+?)(?=\s+(?:quantity|qty|price|rate|ki|ka|ke|and|aur)\b|[,;\n]|$)/i);
  const priceMatch = combined.match(/(?:price|rate|daam|keemat|कीमत|दाम)\s*(?:hai|is|[:=])?\s*(?:₹|rs\.?\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const quantityMatch = combined.match(/(?:quantity|qty|matra|मात्रा)\s*(?:hai|is|[:=])?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i);
  let quantity = quantityMatch ? Number(quantityMatch[1].replace(/,/g, "")) : NaN;
  const latest = userTurns[userTurns.length - 1] || "";
  const latestNumber = latest.match(/^\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*$/);
  const lastAssistant = [...history].reverse().find((item) => item?.role === "assistant")?.content || "";
  if (!(quantity > 0) && latestNumber && /(?:quantity|qty|kitni|kitna|how many|how much)/i.test(String(lastAssistant))) {
    quantity = Number(latestNumber[1].replace(/,/g, ""));
  }
  const price = priceMatch ? Number(priceMatch[1].replace(/,/g, "")) : NaN;
  const asksToday = /(?:aaj|today|आज)/i.test(combined);
  const issueDate = /(?:issue\s*date|issued\s*on)[^\n]{0,60}(?:aaj|today|आज)/i.test(combined) ? indiaToday() : "";
  const dueDate = /(?:due\s*date|due\s*भी|due)[^\n]{0,60}(?:aaj|today|आज)/i.test(combined) || (asksToday && /issue[^\n]{0,80}due/i.test(combined)) ? indiaToday() : "";
  const missing = [];
  if (!client) missing.push("client name");
  if (!item) missing.push("item name");
  if (!(quantity > 0)) missing.push(item ? `${item} ki quantity` : "quantity");
  if (!(Number.isFinite(price) && price >= 0)) missing.push("item price/rate");
  if (missing.length) {
    return { pending: true, missingFields: missing };
  }
  const profile = businessProfile && typeof businessProfile === "object" ? businessProfile : {};
  const invoiceBusiness = {
    name: business || text(profile.name, 160),
    email: text(profile.email, 180), phone: text(profile.phone, 40),
    gstin: text(profile.gstin, 30), address: text(profile.address, 400),
  };
  const invoiceSnapshot = {
    business: invoiceBusiness,
    client: { name: client, company: "", email: "", phone: "", gstin: "", address: "" },
    number: "", issueDate, dueDate, currency,
    items: [{ id: "ai-item-1", description: item, quantity, rate: price, gstRate: 0 }],
    taxRate: 0, taxMode: "split", discountType: "percent", discount: 0,
    notes: "", terms: "", upiId: text(profile.upi_id, 180),
    logo: text(profile.logo_url, 2000), design: "classic",
    ...(workspaceCountryCode !== "IN" ? {
      globalTax: {
        countryCode: workspaceCountryCode, mode: ["US", "CA"].includes(workspaceCountryCode) ? "manual" : "automatic",
        priceMode: "exclusive", placeOfSupply: "", placeOfSupplyConfirmed: false,
        taxCategory: "", taxCategoryConfirmed: false, registrationConfirmed: false,
        collectionObligationConfirmed: false,
        destinationJurisdiction: { state: "", county: "", city: "", province: "" },
        components: [],
      },
      globalTaxProfileSnapshot: {
        countryCode: workspaceCountryCode, registrationNumber: text(profile.tax_registration_number, 80),
        registrationType: text(profile.tax_registration_type, 32),
        registrationStatus: text(profile.tax_registration_status || "unregistered", 24),
        registrationEffectiveFrom: text(profile.tax_registration_effective_from, 10),
        registeredJurisdiction: text(profile.tax_jurisdiction_code, 32),
      },
    } : {}),
  };
  const action = { type: "create_invoice", payload: {
    client_name: client, business_name: invoiceBusiness.name,
    issue_date: issueDate, due_date: dueDate,
    currency, tax_mode: "split", tax_rate: 0, discount_type: "percent", discount: 0,
    is_draft: true, status: "Pending", invoice_snapshot: invoiceSnapshot,
    items: [{ description: item, quantity, rate: price, gst_rate: 0 }]
  }};
  const amountLabel = currency === "INR" ? "₹" : currency + " ";
  const amountLocale = currency === "INR" ? "en-IN" : undefined;
  return { pending: false, action, reply: `Invoice draft ready: ${client} · ${item} × ${quantity} × ${amountLabel}${price.toLocaleString(amountLocale)} = ${amountLabel}${(quantity * price).toLocaleString(amountLocale)}. Review and confirm to save.` };
}


export function parseExpenseConversation(incoming, currencyCode = "INR") {
  const history = incoming.slice(-16);
  const userTurns = taskScopedUserTurns(history, /(?:\b(?:add|create|save|record)\b[\s\S]{0,60}\b(?:expense|expenses)\b|\b(?:expense|expenses)\b[\s\S]{0,60}\b(?:add|create|save|record)\b|(?:kharcha|kharch|खर्च)[\s\S]{0,50}(?:jod|add|bana|record|save|जोड़|बनाओ|दर्ज)|(?:jod|add|bana|record|save|जोड़|बनाओ|दर्ज)[\s\S]{0,50}(?:kharcha|kharch|खर्च))/i);
  const ambiguous = userTurns.some(needsAmountClarification);
  const combined = normalizeBusinessDigits(userTurns.join("\n"));
  if (!/(?:expense|kharcha|kharch|खर्च)/i.test(combined) ||
      !/(?:add|create|save|record|jod(?:o|na)?|bnao|banao|बनाओ|जोड़ो)/i.test(combined)) return null;
  if (ambiguous) return {pending:true, amountConflict:true, missingFields:["amount"]};
  const currency = String(currencyCode || "").trim().toUpperCase();
  const explicit = [...combined.matchAll(/(?:\b(INR|USD|CAD|GBP|AUD|SGD|AED|EUR)\b|([₹£€]))/gi)]
    .map(m=>m[1]?.toUpperCase() || (m[2]==="₹"?"INR":m[2]==="£"?"GBP":"EUR"));
  if (!/^[A-Z]{3}$/.test(currency) || explicit.some(code=>code!==currency) ||
      (combined.includes("$") && !["USD","CAD","AUD","SGD"].includes(currency))) {
    return {pending:true, currencyConflict:true, missingFields:["currency"]};
  }
  const parseMoney = (raw, scale = "") => parseBusinessAmount(String(raw).replace(/,$/,"") + scale) ?? NaN;
  const amountMatch = combined.match(/(?:amount|price|total|cost|value|rakam|रकम|कीमत|दाम)\s*(?:hai|is|[:=])?\s*(?:₹|rs\.?\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*((?:k|thousand|hazaar|hazar|lakh|lac|cr|crore|हजार|हज़ार|लाख|करोड़|करोड)(?![\p{L}\p{M}\p{N}_]))?/iu)
    || combined.match(/(?:₹|rs\.?\s*)([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*((?:k|thousand|hazaar|hazar|lakh|lac|cr|crore|हजार|हज़ार|लाख|करोड़|करोड)(?![\p{L}\p{M}\p{N}_]))?/iu)
    || combined.match(/(?:expense|kharcha|kharch|खर्च)[^0-9₹]{0,50}(?:₹|rs\.?\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*((?:k|thousand|hazaar|hazar|lakh|lac|cr|crore|हजार|हज़ार|लाख|करोड़|करोड)(?![\p{L}\p{M}\p{N}_]))?/iu);
  let amount = amountMatch ? parseMoney(amountMatch[1], amountMatch[2] || "") : NaN;
  const latest = normalizeBusinessDigits(userTurns[userTurns.length - 1] || "");
  const latestNumber = latest.match(/^\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*((?:k|thousand|hazaar|hazar|lakh|lac|cr|crore|हजार|हज़ार|लाख|करोड़|करोड)(?![\p{L}\p{M}\p{N}_]))?\s*$/iu);
  const lastAssistant = [...history].reverse().find((item) => item?.role === "assistant")?.content || "";
  if (!(amount > 0) && latestNumber && /(?:amount|price|total|kitna|kitne|how much|रकम)/i.test(String(lastAssistant))) {
    amount = parseMoney(latestNumber[1], latestNumber[2] || "");
  }
  const namedVendor = combined.match(/(?:vendor|payee|supplier|name|naam|नाम)\s*(?:hai|is|[:=])?\s*([A-Za-z][A-Za-z .'-]{0,80}?)(?=\s+(?:amount|price|total|cost|value|description|purpose|reason|note|category|date|payment|method)\b|[,;\n]|$)/iu);
  const leadingVendor = combined.match(/(?:^|\n)\s*([A-Za-z][A-Za-z .'-]{1,50}?)\s+(?=(?:amount|price|total|description|purpose)\b)/iu);
  const vendor = text(namedVendor?.[1] || leadingVendor?.[1], 120).replace(/[.,;:]+$/, "").trim();
  const descriptionMatch = combined.match(/(?:description|purpose|reason|note)\s*(?:hai|is|[:=])?\s*([A-Za-z][A-Za-z0-9 /&().'-]{0,120}?)(?=\s+(?:amount|price|total|cost|value|vendor|payee|supplier|name|naam|category|date|payment|method)\b|[,;\n]|$)/iu);
  const notes = text(descriptionMatch?.[1], 500).replace(/[.,;:]+$/, "").trim();
  // Newest-turn corrections override older draft values.
  const correctionText = latest;
  const correctionMoney = correctionText.match(/(?:amount|total|rakam|रकम)\s*(?:is|hai|[:=])?\s*(?:₹|rs\.?\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*((?:k|thousand|hazaar|hazar|lakh|lac|cr|crore|हजार|हज़ार|लाख|करोड़|करोड)(?![\p{L}\p{M}\p{N}_]))?|(?:nahi|nahin|not|instead|actually|correction|galat|सही|नहीं)[^\d₹]{0,35}(?:₹|rs\.?\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*((?:k|thousand|hazaar|hazar|lakh|lac|cr|crore|हजार|हज़ार|लाख|करोड़|करोड)(?![\p{L}\p{M}\p{N}_]))?/iu);
  if (correctionMoney) {
    const correctedValue = correctionMoney[1] || correctionMoney[3];
    const correctedScale = correctionMoney[2] || correctionMoney[4] || "";
    const parsedCorrection = parseMoney(correctedValue, correctedScale);
    amount = parsedCorrection;
  }
  const correctionVendor = correctionText.match(/(?:vendor|payee|supplier|name|naam)\s*(?:is|hai|[:=])?\s*([A-Za-z][A-Za-z .'-]{0,70}?)(?=\s+(?:amount|price|total|cost|value|description|purpose|reason|note|category|date|payment|method)\b|[,;\n]|$)/i);
  const correctionNotes = correctionText.match(/(?:description|purpose|reason|note)\s*(?:is|hai|[:=])?\s*([A-Za-z][A-Za-z0-9 /&().'-]{0,100})/i);
  const explicitCategory = combined.match(/category\s*(?:hai|is|[:=])?\s*([A-Za-z ]{2,40}?)(?=\s+(?:amount|price|description|date)\b|[,;\n]|$)/i);
  const lowerNotes = notes.toLowerCase();
  const categoryText = text(explicitCategory?.[1], 50).toLowerCase();
  const effectiveVendor = text(correctionVendor?.[1] || vendor, 120).replace(/[.,;:]+$/, "").trim();
  const effectiveNotes = text(correctionNotes?.[1] || notes, 500).replace(/[.,;:]+$/, "").trim();
  const categorySource = (effectiveNotes + " " + categoryText).toLowerCase();
  const category = /salary|wage|payroll/i.test(categorySource) ? "Salary"
    : /rent|kiraya/i.test(categorySource) ? "Rent"
    : /material|raw material|maal/i.test(categorySource) ? "Raw Materials"
    : /electric|bill|utility|bijli/i.test(categorySource) ? "Utilities"
    : /delivery|transport|freight|logistic/i.test(categorySource) ? "Logistics"
    : /software|subscription|hosting/i.test(categorySource) ? "Software"
    : /ad|advertis|marketing/i.test(categorySource) ? "Marketing"
    : allowedCategories.find((value) => value.toLowerCase() === categoryText) || "Other";
  if (!(amount > 0)) return { pending: true, missingFields: ["amount"] };
  const action = { type: "create_expense", payload: { vendor: effectiveVendor, amount, category, notes: effectiveNotes } };
  return { pending: false, action, reply: "Expense draft ready: " + (effectiveVendor ? effectiveVendor + " · " : "") + (currency === "INR" ? "₹" : currency + " ") + amount.toLocaleString(currency === "INR" ? "en-IN" : "en-GB") + " · " + category + (effectiveNotes ? " · " + effectiveNotes : "") + ". Review and confirm to save." };
}
