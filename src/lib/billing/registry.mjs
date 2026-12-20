// Draft v2, with the owner's UAE USD checkout override. Invoice currency remains AED.
export const tiers = ["free","plus","pro","business","enterprise"];
export const names = ["Free","Plus","Pro","Business","Enterprise"];
// Billing currency, Plus, Pro, Business, Enterprise starting price, extra seat.
// UAE retains the approved AED Enterprise quote and AED seat offer separately.
export const markets = {
  IN:["INR",499,1299,2999,7999,149], US:["USD",15,35,79,249,5],
  GB:["GBP",12,29,65,199,4], AE:["USD",15,35,79,899,19],
  CA:["CAD",20,48,109,339,7], AU:["AUD",23,53,119,379,8], SG:["SGD",20,47,105,329,7],
};
// -1 means unlimited subject to fair use. null requires an explicit contract allowance.
export const limits = {
  team_members:[1,3,5,15,-1], accountants:[1,1,2,5,-1], documents:[30,300,1500,10000,null],
  clients:[50,-1,-1,-1,-1], stock:[50,-1,-1,-1,-1], warehouses:[0,1,3,10,-1],
  entities:[1,1,1,3,-1], employees:[0,0,0,25,null], nova:[20,300,1500,6000,null],
  ocr:[5,30,200,1000,null], signatures:[0,0,20,100,null], emails:[0,0,2000,10000,null],
  rules:[0,0,10,50,null], runs:[0,0,2000,20000,null], storageGB:[0.5,5,25,100,null],
  views:[2,5,20,-1,-1], reports:[0,3,10,-1,-1], recurring:[0,5,50,-1,-1],
  templates:[2,5,-1,-1,-1], csvRows:[100,-1,-1,-1,-1], pins:[6,6,6,6,6],
};
export const monthly = ["documents","nova","ocr","signatures","emails","runs"];
export const audit = ["30 days","90 days","1 year","3 years","Contract"];
export const support = ["Help center","Email · 48 h","Email and chat · 24 h","Priority and phone · 8 h","Dedicated manager and SLA"];
export const packs = ["Seat","Payroll employee","Entity","Warehouse","Storage","Nova","OCR","Assisted migration"];
const byTier = [
  "invoice.issue invoices quotations quote.convert download_pdf save print secure_link whatsapp_share phone.sms phone.email payment_reminders reminders crm catalog expenses stock money.summary invoice.tax reports sales.outstanding nova ocr vault imports docs profile settings billing security two_factor activity audit.view owner help peopleWork integrations base_currency workspace_currency data.export signed.view sent.pay links.open payroll.history dark_mode languages nova.sparkle accountant",
  "orders challans notes recurring remove_footer reminders.auto payment.links portal leads lead_pipeline suppliers purchases inventory.variants inventory.barcodes inventory.alerts inventoryWorkspace books banking payments taxSummary gst gstr1_export gstr3b team team_management tasks reports.collections reports.custom usage brief signals email",
  "premium_designs custom_logo whatsapp.receipts whatsapp.reminders portal.support contracts signature crm.pipelines pipelines crm.scoring crm.forecast crm.forms campaigns tickets purchaseOrders receipts banking.rules multi_currency finance gst.itc gst.calendar gst.qrmp tds einvoice eway taxRules approvals tasks.team brief.delivery nova.queue nova.whatsapp whatsapp automations imports.formats",
  "templates.custom crm.assignment campaigns.whatsapp tickets.intake tickets.automation suppliers.portal serial inventory.forecast banking.approvals budgets profitability entities enterprise.consolidation claims einvoice.bulk roles.custom roles.branch enterprise.approvals projects hr payroll analytics nova.agents nova.scheduled imports.assisted api api.requests webhooks mcp shopify stores security.enforce google.sso enterprise.audit_export enterprise.security_setup policies backups markets enterprise",
  "saml oidc sandbox",
];
export const minimum = Object.fromEntries(byTier.flatMap((row,i)=>row.split(" ").map(key=>[key,i])));
export const roadmap = ["einvoice","einvoice.bulk","eway","saml","oidc","bank.feeds","foreign.returns"];
export const beta = ["tds","payroll","gstr1_export","nova.whatsapp","whatsapp","ocr"];
export const indiaOnly = ["gst","gstr1_export","gstr3b","gst.itc","gst.calendar","gst.qrmp","tds","einvoice","einvoice.bulk","eway"];
export function availability(key,country) {
  if (roadmap.includes(key) || (indiaOnly.includes(key) && country !== "IN") ||
    (key==="payroll" && !["IN","AE"].includes(country))) return "Coming soon";
  return beta.includes(key) ? "Beta" : "Live";
}
export function price(country,tier,period) {
  const row = markets[country], index = tiers.indexOf(tier);
  if (!Array.isArray(row) || index < 1 || index > 3 || !["monthly","yearly"].includes(period)) return null;
  return { id:"v2_"+tier+"_"+period, currency:row[0], amountMinor:row[index]*(period==="yearly"?1000:100),
    provider:country==="IN"?"cashfree":"paddle", period:period==="yearly"?"year":"month" };
}
export function meter(limit,used,monthlyResource) {
  if (limit===-1) return {remaining:Infinity, warning:false};
  const cap = limit ?? 0;
  const hard = cap + (monthlyResource ? Math.floor(cap/10) : 0);
  return {remaining:Math.max(0,hard-used),warning:cap>0 && used>=cap*.8};
}
export const registry = {tiers,names,markets,limits,minimum,monthly,indiaOnly,roadmap,beta,audit,support,packs};
