// Exact read intents only. Never consume a command, confirmation or attachment.
export function overviewLanguage(text) {
  const q = text.trim().toLowerCase().replace(/^nova[, ]+/, "").replace(/[?.!।]+$/, "").replace(/\s+/g," ").trim();
  if (/^(?:how(?: is|'s)? my business(?: (?:doing|running))?|(?:my |today's )?(?:business (?:overview|update|summary|health)|daily brief|overdue invoices))$/.test(q)) return "en";
  if (/^(?:(?:achcha to |to )?(?:mera |hamara )?business (?:kaisa chal raha hai|kaisa hai|update do|ka haal batao)|aaj ka update do|overdue invoices dikhao|मेरा बिजनेस कैसा चल रहा है|to mujhe basic update do na kya ho raha hai business mein)$/.test(q)) return "hi";
  return null;
}

export function renderBrief(data, language) {
  const hi = language === "hi";
  const count = n => Number.isSafeInteger(n) && n >= 0;
  if (!data || !["admin","manager","accountant"].includes(data.role) ||
      !/^[A-Z]{3}$/.test(data.currency) || !/^\d{4}-\d{2}-\d{2}$/.test(data.asOf) ||
      !count(data.pending) || !count(data.overdue) || data.overdue > data.pending ||
      !/^-?\d{1,12}(?:\.\d+)?$/.test(data.issued)) return null;
  const value = new Intl.NumberFormat(data.currency === "INR" ? "en-IN" : "en-GB", {
    style:"currency", currency:data.currency, currencyDisplay:"code",
  }).format(Number(data.issued));
  const lines = [
    "Plivex · " + data.asOf + " · " + data.currency,
    (hi ? "Is mahine ki billing " : "Invoiced this month ") + value,
    (hi ? "Khule invoices " : "Open invoices ") + data.pending + " · Overdue " + data.overdue,
  ];
  const stock = data.role !== "accountant" && count(data.lowStock);
  if (stock) lines.push((hi ? "Reorder level par ya neeche " : "At or below reorder level ") + data.lowStock);
  if (data.overdue) lines.push(hi ? "Pehle sabse purane overdue invoice ka payment check karein." : "Check the oldest overdue invoice for recent payments before following up.");
  else if (stock && data.lowStock) lines.push(hi ? "Order dene se pehle incoming stock check karein." : "Check incoming stock before reordering.");
  else lines.push(hi ? "Agla step — agle 7 din ki dues check karein." : "Next, review payments due in the next 7 days.");
  lines.push(hi ? "Billing se cash collection ya profit pata nahi chalta." : "Invoiced amounts do not measure collections or profit.");
  return lines.join("\n");
}

// App-only: use verified currency aggregates. Never infer individual invoice
// numbers from aggregate counts or combine currencies without an FX rate.
export function appBrief(query, context, summary) {
  const lang = overviewLanguage(query);
  const snapshot = context?.business_analytics;
  if (!lang || /overdue invoices/i.test(query) || snapshot?.verified !== true || snapshot.ok !== true) return "";
  const rows = context.receivables_analytics;
  if (!Array.isArray(rows) || !rows.length || rows.length > 12) return "";
  const hi = lang === "hi";
  const lines = [hi ? "Vasooli aur stock ka update" : "Collections and inventory"];
  const seen = new Set();
  let late = false;
  for (const row of rows) {
    if (!row || !/^(INR|GBP|USD|AED|CAD|AUD|SGD)$/.test(row.currency) || seen.has(row.currency)) return "";
    seen.add(row.currency);
    const {overdue_invoice_count: n, overdue_minor: amount, outstanding_minor: open} = row;
    if (row.counts_only === true && Number.isSafeInteger(n) && n >= 0 &&
        Number.isSafeInteger(row.open_invoice_count) && row.open_invoice_count >= n) {
      lines.push(row.currency + " · Open " + row.open_invoice_count + " · Overdue " + n +
        (hi ? " · amount verify nahi hua" : " · balance unavailable"));
      late ||= n > 0;
      continue;
    }
    if (![n,amount,open].every(x => Number.isSafeInteger(x) && x >= 0) || amount > open || (n > 0) !== (amount > 0)) return "";
    const money = x => (x / 100).toLocaleString(row.currency === "INR" ? "en-IN" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    lines.push(row.currency + (hi ? " · Kul baaki " : " · Outstanding ") + money(open) + " · Overdue " + money(amount) + " (" + n + ")");
    late ||= n > 0;
  }
  if (summary?.conflict) lines.push(hi ? "Stock count match nahi hua. Order se pehle check karein." : "Stock counts disagree. Verify before ordering.");
  else if (summary?.workspaceCount != null) lines.push("Low stock · " + summary.workspaceCount);
  else if (summary?.lowRowsSeen) lines.push((hi ? "Loaded rows mein low stock · " : "Low stock in loaded rows · ") + summary.lowRowsSeen);
  else lines.push(hi ? "Low stock count verify nahi hua." : "Low stock count unavailable.");
  if (late) lines.push(hi ? "Pehle overdue invoices ko latest payments se milayein, phir follow-up karein." : "Match overdue invoices against recent payments before following up.");
  else if (summary?.lowRowsSeen) lines.push(hi ? "Order se pehle incoming stock check karein." : "Check incoming stock before reordering.");
  else lines.push(hi ? "Agla step — agle 7 din ki dues check karein." : "Next, review payments due within 7 days.");
  lines.push(hi ? "Is data se profit verify nahi hota." : "These figures alone cannot establish profit.");
  return lines.join("\n");
}
