// Editorial navigation only. Permission and plan decisions belong to the app.
export const products = [
  ['nova','Nova AI','Decide who needs a call today','Ask which invoices are overdue. Check the latest receipt before acting on the answer.','Owner brief|Business questions|Payment follow-up|Cash flow insights|Business signals|Action review|Document OCR (check availability)|Private vault (check availability)','nova'],
  ['sell','Sales & invoicing','Turn an agreed price into a clear invoice','Keep the agreed quote alongside the delivery record. Bill only the quantity covered by your agreement.','Quotations|Sales orders|Delivery challans|Invoices|Recurring invoices|Discounts|Credit notes|Debit notes|PDF sharing|Branding|Payment tracking','sales'],
  ['customers','Customer relationships','Give the next conversation some context','Log the customer’s requirement, name the person responsible and agree on a follow-up date before moving a lead forward.','Customer directory|Leads|Pipelines and forecast|Customer history|Ledgers|Lead forms|Customer portal','crm'],
  ['outreach','Campaigns & reminders','Keep sales messages separate from payment reminders','Review permission and contact preferences before a campaign. Exclude paid invoices from a collection follow-up.','Email campaigns|Email setup|WhatsApp (provider setup required)|Contact preferences|Payment reminders|Follow-ups|Communication history','collections'],
  ['inventory','Inventory & warehouses','Know what you can promise','Compare the order quantity with stock in the dispatch warehouse. Check reservations before committing to a delivery date.','Items|Services|Warehouses|Stock movements|Stock transfers|Reorder levels|Batch tracking|Serial numbers|Stock valuation','stock'],
  ['buy','Purchases & suppliers','Catch short deliveries before paying a bill','Compare ordered, received and billed quantities. Keep the supplier reference with any disputed units.','Suppliers|Purchase orders|Goods receipts|Supplier bills|Supplier onboarding|Purchase returns|Supplier portal','stock'],
  ['money','Books & banking','Trace a payment from bank to books','Match a statement line to the related invoices. Check fees and partial payments before closing the period.','Expenses|Receivables|Payables|Ledgers|Bank CSV import|Reconciliation|Cash flow|Budgets|Multi-currency|Entity consolidation|Financial intelligence','books'],
  ['tax','Tax & reporting','Check the numbers behind a tax summary','Compare an invoice with its PDF and reporting period. Ask a local adviser to verify your setup before filing.','Invoice tax|GST|VAT|Sales tax|Tax summary|India GSTR-1 export review|GSTR-3B worksheet|GSTR-2B matching|ITC review|Tax calendar|Tax rules|E-invoice (confirm live access)|E-way bill (confirm live access)|TDS (check regional availability)','tax'],
  ['people','HR & payroll','Review what changed this pay period','Check joiners, departures, time off and adjustments before a reviewer signs off. Verify local payroll support before use.','Employee records|Attendance|Leave|Salary components|Expense claims|Payroll review|Payslips','people'],
  ['work','Projects & teamwork','Make the next handoff explicit','A delivery exception needs an owner, a deadline and a decision. Attach the order reference to the task so colleagues can follow up.','Tasks|Projects|Team messages|Approvals|Assignments|Team roles','people'],
  ['documents','Contracts & documents','Keep the signed agreement in reach','Compare the final scope and price with the accepted quote. Check the signer and retain a copy of the approved version.','Contracts|Signature requests|E-signature provider setup|Templates|Document storage|Sharing|Version review','crm'],
  ['support','Customer support','Follow an issue through resolution','When a customer reports a missing item, identify the original order and affected quantity. Confirm delivery of the replacement before closing.','Tickets|Assignment|Customer enquiries|Status tracking|Resolution notes','crm'],
  ['insights','Reports & analytics','See what changed between sales and cash','Read sales alongside collections and outstanding balances. Compare the same dates and currency across each report.','Sales reports|Purchases|Collection reports|Outstanding balances|Expense reports|Inventory reports|Custom reports|CSV exports|Usage reports','reports'],
  ['connect','Imports & integrations','Move your records in manageable steps','Test a small sample first. Match customer identifiers, dates, currencies and opening balances before importing the remaining records.','CSV imports|Data migration|Public API and MCP|Keys|Webhooks and events|Automations|Shopify (check availability)|Integrations registry|Developer documentation','connect'],
  ['access','Security & access','Give each person the access they need','List who can view, edit and approve sensitive records. Review permissions when responsibilities change or a teammate leaves.','Team invitations|Role-based access|Permissions|Two-factor authentication|Account activity|Audit history|Business profile|Workspace settings|Plan and billing|Enterprise controls|Approval policies|Help centre','connect']
]

export const regions = ['in','us','uk','ae','ca','au','sg']
export const industries = [
  ['Retail','inventory','Compare sales of each size and colour with the shelf count before reordering.'],
  ['Wholesale','buy','Match carton sizes on the supplier bill with the units sold to each shop.'],
  ['Distribution','inventory','Check which warehouse can dispatch the full order and which lines need a transfer.'],
  ['Manufacturing','buy','Compare component receipts with the supplier order before accepting a production deadline.'],
  ['Freelancers','sell','Split a design commission into deposit, draft and final delivery. Check what remains to bill.'],
  ['Consulting','documents','Agree on billable hours and a spending limit before adding extra work.'],
  ['Digital agencies','work','Assign client feedback to the right creative lead and record the final approval.'],
  ['Software teams','support','Connect a support request to the customer and the service covered by their agreement.'],
  ['E-commerce','money','Match a marketplace payout against orders, refunds and selling fees.'],
  ['Construction','documents','Keep changes to materials and labour with the approved project scope.'],
  ['Electronics','inventory','Record the serial number before issuing a replacement for a returned unit.'],
  ['Mobile stores','support','Track a repair from intake to collection with a reference and an agreed estimate.'],
  ['Furniture','sell','Quote delivery and assembly separately so a partial shipment is easy to review.'],
  ['Clothing','inventory','Compare returns by size with the available quantity for your next order.'],
  ['Restaurants','buy','Check the quantity of fresh supplies received against the daily delivery note.'],
  ['Food distribution','inventory','Review batches and dispatch dates before allocating a wholesale order.'],
  ['Education','money','Reconcile instalments against each course invoice at the end of the month.'],
  ['Coaching centres','customers','Follow a course enquiry from the first call through the trial class.'],
  ['Logistics','work','Assign a delayed shipment to a dispatcher and set the next customer update.'],
  ['Transport','insights','Compare fuel costs and customer charges for the same billing period.'],
  ['Real estate','customers','Record the preferred location and next viewing date for each lead.'],
  ['Professional services','sell','Review retainers and reimbursable expenses before the monthly billing run.'],
  ['Repair services','support','Record customer approval for extra parts before the repair continues.'],
  ['Import & export','money','Check the invoice currency and bank conversion separately before closing the balance.'],
  ['Startups','nova','Review overdue customers alongside the next supplier payment before hiring.'],
  ['Enterprise teams','access','Separate purchasing, receiving and approval responsibilities across departments.']
]
