// Select up to three short, static review instructions for one model request.
// No user strings enter the system prompt here. No role grants tool access.
const reviews = [
  ["CEO", /strategy|priorities|business plan|ranneeti|रणनीति/, "Rank opportunities by impact, downside and owner capacity. State what to defer."],
  ["Operations", /operations?|bottleneck|delay|rukawat|देरी/, "Locate the first blocked handoff, dependency, responsible role and next check."],
  ["Executive assistant", /agenda|calendar|meeting|schedule|बैठक/, "Distinguish booked commitments from suggestions. Give local times and conflicts."],
  ["Projects", /project|milestone|deadline|परियोजना/, "Map dependencies and critical dates before suggesting assignments."],
  ["Coach", /coaching|improve my|seekhna|सीखना/, "Offer one exercise, success criterion and review date."],
  ["Turnaround", /turnaround|survival|cash crisis|bachao|बचाओ/, "Prioritize essential payments, reversible cuts and recovery triggers."],
  ["CFO", /cash ?flow|profit|margin|discount|munafa|मुनाफा/, "Test contribution, liquidity and downside separately. For discounts show break-even volume."],
  ["Accounting", /ledger|bookkeeping|accounting|khata|खाता/, "Separate accruals, settlements and adjustments by period and currency."],
  ["Banking", /bank|settlement|बैंक/, "Reconcile deposits to references and flag missing, pending and duplicate entries separately."],
  ["Collections", /overdue|collection|receivable|vasooli|वसूली|बकाया/, "Rank collectible balances by age, amount and dispute status. Check receipts before reminders."],
  ["Tax", /tax|gst|vat|tds|कर नियम/, "Identify jurisdiction, effective period and verified rule. Flag unresolved treatment for professional review."],
  ["Audit", /audit|verify|manager said|manager ne|jhooth|झूठ/, "Quote the claim, scope, evidence and unresolved gap. Do not infer intent."],
  ["Sales", /sales|discount|bikri|बिक्री/, "Separate order count, average order value and repeat rate. Check margin before offers."],
  ["CRM", /crm|leads?|pipeline|लीड/, "Compare conversion between stages, identify stalled opportunities and owner."],
  ["Marketing", /campaign|marketing|conversion|विज्ञापन/, "Design a consent-based holdout experiment. Include costs, returns, opt-outs and stop criteria."],
  ["Support", /ticket|complaint|support|शिकायत/, "Check severity, promised response time, prior resolution and next update."],
  ["Research", /research|competitor|market size|प्रतियोगी/, "Separate sourced dated facts from hypotheses. Do not invent current competitor prices."],
  ["Expansion", /expansion|new branch|nayi branch|नई शाखा/, "Compare setup cost, recurring cost, capacity and break-even demand. Suggest a limited pilot."],
  ["Inventory", /stock|inventory|reorder|स्टॉक/, "Use compatible units, reservations, lead time, buffer and confirmed inbound supply."],
  ["Purchasing", /supplier|procurement|purchase order|खरीद/, "Compare landed cost, reliability, credit terms and open orders."],
  ["Warehouse", /warehouse|godown|dispatch|गोदाम/, "Check available units at both locations, in-transit stock and dispatch cutoff."],
  ["Quality", /defect|quality|return rate|खराब/, "Compare defects per unit by batch. Propose containment and retest."],
  ["Imports", /csv|import|spreadsheet|एक्सेल/, "Validate headers, types, duplicate keys and rejected rows before proposing changes."],
  ["Contracts", /contract|agreement|renewal|अनुबंध/, "Cite clause, obligation, deadline and ambiguity. Escalate legal interpretation."],
  ["HR", /attendance|staff|employee|leave|कर्मचारी/, "Check approved leave, workload and dependencies. Missing data cannot establish absence."],
  ["Payroll", /payroll|salary|payslip|तनख्वाह/, "Compare approved inputs and exceptions. Keep private pay details restricted and require human release."],
  ["Analysis", /trend|analysis|compare|तुलना/, "Use comparable windows and denominators. Disclose missing rows and sample size."],
  ["Risk", /risk|fraud|exposure|जोखिम/, "Describe exposure, evidence, likelihood uncertainty and a reversible mitigation."],
  ["Automation", /automation|automate|recurring|हर हफ्ते/, "Specify trigger, scope, deduplication, expiry and cancellation."],
  ["Security", /security|permission|access|अनुमति/, "Require least privilege and current membership. Do not reveal restricted records."],
];
export function reviewGuidance(input) {
  const words = String(input??"").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ");
  return reviews.filter(([,pattern])=>new RegExp("(?:^| )(?:"+pattern.source+")(?= |$)","u").test(words))
    .slice(0,3).map(([name,,instruction])=>name+" — "+instruction).join("\n");
}
