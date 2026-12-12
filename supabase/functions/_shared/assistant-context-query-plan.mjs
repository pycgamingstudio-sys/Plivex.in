const matches = (value, pattern) => pattern.test(String(value || "").toLowerCase());

export function isOperationsReviewRequest(userText = "") {
  const text = String(userText).slice(0, 5000);
  return /\b(?:operations? (?:review|overview|audit|health)|business health(?: check)?|how (?:is|are) (?:my|our|the) (?:business|operations) (?:doing|running))\b/i.test(text)
    || /\b(?:review|audit|assess|analy[sz]e|evaluate|check|improve)\b[^.!?\n]{0,65}\b(?:(?:my|our|the|this) (?:business|workspace)(?! (?:profile|name|settings|address|plan))|(?:business )?operations)\b/i.test(text)
    || (/\b(?:my|our|this) (?:business|workspace|operations)\b/i.test(text) && /\b(?:internal (?:issues|problems|bottlenecks)|areas? (?:for|to) improv(?:e|ement)|what(?: is|'s) wrong|what should (?:I|we) improve)\b/i.test(text))
    || /\b(?:mera|mere|hamara|hamare) (?:business|vyapar|karobar|kaam)\b[^.!?\n]{0,65}\b(?:kaisa chal|kaise chal|dikkat|kami|sudhar|behtar|improve|review)/i.test(text)
    || /(?:व्यापार|बिज़?नेस|कारोबार|कामकाज)[^।!?\n]{0,65}(?:समीक्षा|सुधार|दिक्कत|समस्या|कैसा चल)/u.test(text);
}

export function getLiveContextQueryPlan(userText = "") {
  const text = String(userText || "").slice(0, 5000);
  const workspaceOverview = matches(text, /\b(?:workspace|work space|business|company)\b.{0,40}\b(?:data|records|overview|summary|snapshot|details)\b|\b(?:my|our)\s+(?:workspace|business|company)\b(?!\s+(?:settings|profile|name|address|plan))|\b(?:mera|meri|mere|hamara|hamari|hamare)\s+(?:workspace|business|company|data)\b|\b(?:workspace|business|company)\s+(?:ka|ki|ke)\s+(?:data|records|details)\b|\b(?:workspace|business)\s+data\b/);
  const finance = matches(text, /\b(sales|revenue|profit|loss|cash[\s-]?flow|cashflow|financial|finance|income|turnover|performance|business report|business performance|growth|p&l|forecast|financial position|business intelligence|payment risk)\b|बिक्री|मुनाफा|लाभ|नुकसान|कमाई|आमदनी|व्यापार की स्थिति|नकदी प्रवाह|पूर्वानुमान/);
  const invoiceIntent = matches(text, /\b(invoice|invoices|bill|billing|payment|paid|pending|overdue|receivable|outstanding|reminder|reminders)\b|इनवॉइस|बिल|भुगतान|बकाया/);
  const clientIntent = matches(text, /\b(client|clients|customer|customers|grahak|contact)\b|ग्राहक/);
  const inventoryIntent = matches(text, /\b(stock|inventory|product|products|item|items|warehouse|godown|batch|transfer|low stock)\b|स्टॉक|माल|गोदाम|भंडार/);
  const expenseIntent = matches(text, /\b(expense|expenses|cost|costs|kharcha|kharche|spending)\b|खर्च|व्यय/);
  const quotationIntent = matches(text, /\b(quotation|quotations|quote|quotes|estimate)\b|कोटेशन/);
  const leadIntent = matches(text, /\b(lead|leads|prospect|pipeline)\b|लीड/);
  const serviceIntent = matches(text, /\b(service|services|rate card)\b|सेवा/);
  const purchasingIntent = matches(text, /\b(purchase order|purchase orders|purchasing|supplier|suppliers|receipt|receiving|goods received|procurement)\b|खरीद आदेश|सप्लायर|माल आया/);
  const profileIntent = matches(text, /\b(business profile|company profile|business details|gstin|tax registration|my business|workspace settings|country|currency)\b|व्यवसाय प्रोफाइल|जीएसटीआईएन/);
  const invoiceCreateIntent = matches(text, /\b(create|make|new|draft|prepare|bana|banao|banana)\b.*\b(invoice|bill|quotation|quote)\b|\b(invoice|bill|quotation|quote)\b.*\b(create|make|new|draft|prepare)\b/);

  const operationsReview = isOperationsReviewRequest(text) || /\b(?:business intelligence|analyse|analyze)\b[\s\S]{0,100}\b(?:business|workspace|company|operations)\b/i.test(text) || /\b(?:my|our|this|mere|mera|hamara|hamare)\s+(?:business|workspace|company|vyapar|karobar)\b[\s\S]{0,100}\b(?:analyse|analyze|review|audit|assess|improve|sudhar|behtar)\b/i.test(text);
  const broadWorkspaceContext = workspaceOverview || operationsReview;
  const inventory = inventoryIntent || purchasingIntent || broadWorkspaceContext;
  return {
    invoices: invoiceIntent || finance || invoiceCreateIntent || broadWorkspaceContext,
    clients: clientIntent || broadWorkspaceContext || (invoiceCreateIntent && matches(text, /\b(client|customer|grahak)\b|ग्राहक/)),
    stock: inventory || invoiceCreateIntent,
    expenses: expenseIntent || finance || broadWorkspaceContext,
    quotations: quotationIntent || invoiceCreateIntent || broadWorkspaceContext,
    leads: leadIntent || broadWorkspaceContext,
    services: serviceIntent || invoiceCreateIntent || broadWorkspaceContext,
    businessProfile: profileIntent || finance || invoiceIntent || expenseIntent || invoiceCreateIntent || broadWorkspaceContext,
    purchasing: purchasingIntent || broadWorkspaceContext,
    inventory,
    bankStatements: finance || broadWorkspaceContext,
    workspaceOverview,
    operationsReview,
  };
}
