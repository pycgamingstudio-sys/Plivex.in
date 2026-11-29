import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildCashflowForecast, buildCustomBusinessReport, buildSalesTrend, buildBusinessHealthScore, buildInvoiceAuditFindings, buildExpenseDuplicateCandidates, buildInventoryReorderSuggestions } from "../analytics/business-insights.js";

const invoices=[
 {number:"INV-1",issueDate:"2026-10-05",dueDate:"2026-11-25",clientName:"A Ltd",total:1180,amountPaid:500,currency:"INR",status:"Pending"},
 {number:"INV-2",issueDate:"2026-10-10",dueDate:"2026-12-05",clientName:"B Ltd",total:590,currency:"INR",status:"Paid"},
 {number:"INV-3",issueDate:"2026-09-10",dueDate:"2026-10-10",clientName:"A Ltd",total:1000,currency:"USD",status:"Pending"},
 {number:"INV-D",issueDate:"2026-10-12",dueDate:"2026-11-20",total:200,currency:"INR",status:"Draft"},
];
const expenses=[
 {date:"2026-08-02",vendor:"Rent",category:"Rent",amount:300,currencyCode:"INR"},
 {date:"2026-09-02",vendor:"Rent",category:"Rent",amount:330,currencyCode:"INR"},
 {date:"2026-10-02",vendor:"Utilities",category:"Utilities",amount:270,currencyCode:"INR"},
];

test("custom BI report groups selected metric by month/customer/category and isolates currency",()=>{
 const rows=buildCustomBusinessReport({invoices,expenses,metric:"revenue",groupBy:"party",currency:"INR"});
 assert.deepEqual(rows.map(x=>x.label),["A Ltd","B Ltd"]);
 assert.equal(rows[0].amount,1180);
 assert.equal(rows[1].amount,590);
 const category=buildCustomBusinessReport({invoices,expenses,metric:"expenses",groupBy:"category",currency:"INR"});
 assert.equal(category.find(x=>x.label==="Rent").amount,630);
});

test("custom BI collected and outstanding metrics include partial receipts and exclude drafts",()=>{
 const collected=buildCustomBusinessReport({invoices,expenses,metric:"collected",groupBy:"month",currency:"INR",isPaid:(x)=>x.status==="Paid"});
 const outstanding=buildCustomBusinessReport({invoices,expenses,metric:"outstanding",groupBy:"month",currency:"INR",isPaid:(x)=>x.status==="Paid"});
 assert.equal(collected.reduce((sum,x)=>sum+x.amount,0),1090);
 assert.equal(outstanding.reduce((sum,x)=>sum+x.amount,0),680);
});

test("cashflow forecast includes known receivables and trailing expense average",()=>{
 const rows=buildCashflowForecast({invoices,expenses,currency:"INR",asOf:"2026-11-22",isPaid:(x)=>x.status==="Paid",months:3});
 assert.equal(rows[0].expectedInflows,680);
 assert.equal(rows[0].projectedExpenses,300);
 assert.equal(rows[1].expectedInflows,0);
 assert.equal(rows[0].netCashflow,380);
});

test("sales trend returns monthly revenue, expenses and period growth",()=>{
 const rows=buildSalesTrend({invoices,expenses,currency:"INR",asOf:"2026-11-22",months:3});
 assert.equal(rows.length,3);
 assert.equal(rows[1].sales,1770);
 assert.equal(rows[1].expenses,270);
});


test("Reports UI exposes custom BI filters and forecast assumptions",async()=>{
 const ui=await readFile(new URL("../../components/dashboard/ReportsTab.jsx",import.meta.url),"utf8");
 assert.match(ui,/Custom business intelligence/);
 assert.match(ui,/Cash-flow forecast and sales trend/);
 assert.match(ui,/previous three calendar months/);
 assert.match(ui,/Export custom report/);
 const healthUi=await readFile(new URL("../../components/workspace/WorkspaceAnalyticsPanel.jsx",import.meta.url),"utf8");
 assert.match(healthUi,/Business health & data-quality review/);
 assert.match(healthUi,/Run health review/);
});


test("business health score is transparent, currency-isolated and omits unavailable dimensions",()=>{
 const result=buildBusinessHealthScore({
  currency:"INR",asOf:"2026-11-22",
  invoices:[
   {id:"1",total:1000,amount_paid:600,currency:"INR",status:"Pending",due_date:"2026-11-20",is_draft:false},
   {id:"2",total:500,amount_paid:500,currency:"INR",status:"Paid",due_date:"2026-11-25",is_draft:false},
   {id:"3",total:999,currency:"USD",status:"Pending",due_date:"2026-11-20",is_draft:false},
  ],
  expenses:[{amount:300,currency_code:"INR",status:"active"}],
  stock:[{quantity:2,low_stock:5},{quantity:10,low_stock:2}],
 });
 assert.ok(Number.isInteger(result.score)&&result.score>=0&&result.score<=100);
 assert.deepEqual(result.dimensions.map(x=>x.key),["collections","overdue_receivables","inventory","operating_margin"]);
 assert.equal(result.dimensions[0].detail.invoiced,1500);
 assert.equal(result.dimensions[0].detail.collected,1100);
 assert.equal(result.dimensions[1].detail.overdue,400);
 assert.equal(result.dimensions[2].detail.lowStockItems,1);
 assert.equal(result.currency,"INR");
});

test("invoice audit returns review findings without mutating source invoices",()=>{
 const invoices=[
  {id:"a",number:"INV-1",client_name:"A Ltd",issue_date:"2026-11-10",due_date:"2026-11-01",total:100,status:"Pending"},
  {id:"b",number:"INV-1",client_name:"B Ltd",issue_date:"2026-11-10",due_date:"2026-11-20",total:100,status:"Pending"},
  {id:"c",number:"INV-3",client_name:"",issue_date:"bad",total:-1,status:"Pending"},
 ];
 const before=JSON.stringify(invoices);
 const findings=buildInvoiceAuditFindings({invoices});
 assert.ok(findings.some(x=>x.id==="a"&&x.code==="due_date_before_issue_date"));
 assert.ok(findings.some(x=>x.id==="a"&&x.code==="duplicate_invoice_number"));
 assert.ok(findings.some(x=>x.id==="c"&&x.code==="missing_customer"));
 assert.ok(findings.some(x=>x.id==="c"&&x.code==="negative_invoice_total"));
 assert.equal(JSON.stringify(invoices),before);
});

test("expense duplicate candidates require exact vendor, date, amount and currency match",()=>{
 const result=buildExpenseDuplicateCandidates({expenses:[
  {id:"1",vendor:"Vendor A",date:"2026-11-01",amount:120,currency_code:"INR"},
  {id:"2",vendor:" vendor a ",date:"2026-11-01",amount:120,currency_code:"INR"},
  {id:"3",vendor:"Vendor A",date:"2026-11-01",amount:120,currency_code:"USD"},
 ]});
 assert.equal(result.length,1);
 assert.deepEqual(result[0].expenseIds,["1","2"]);
 assert.equal(result[0].requiresHumanReview,true);
});

test("inventory reorder suggestions respect lead time, safety stock and unit separation",()=>{
 const result=buildInventoryReorderSuggestions({items:[
  {id:"a",name:"Sugar",quantity:10,low_stock:5,average_daily_sales:2,lead_time_days:3,unit:"kg"},
  {id:"b",name:"Box",quantity:20,low_stock:5,average_daily_sales:1,lead_time_days:2,unit:"pcs"},
 ]});
 assert.equal(result.length,1);
 assert.equal(result[0].itemId,"a");
 assert.equal(result[0].reorderThreshold,20);
 assert.equal(result[0].suggestedQuantity,30);
 assert.equal(result[0].unit,"kg");
});
