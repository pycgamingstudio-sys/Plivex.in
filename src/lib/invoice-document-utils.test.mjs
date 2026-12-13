import test from "node:test";
import assert from "node:assert/strict";
import { computeTotal, dateLabel, money, normalizePhone } from "./invoice-document-utils.js";
test("percentage and fixed discounts retain existing invoice totals", () => {
 const base={items:[{quantity:"2",rate:"100",gstRate:10},{quantity:"1",rate:"100",gstRate:20}],taxRate:18,discountType:"percent",discount:"10"};
 assert.equal(computeTotal(base),306);
 assert.ok(Math.abs(computeTotal({...base,discountType:"fixed",discount:"50"}) - 850 / 3) < 1e-9);
});
test("verified multi-country tax totals remain authoritative",()=>assert.equal(computeTotal({items:[{quantity:1,rate:100}],discount:10,discountType:"fixed",globalTaxCalculation:{status:"verified",ok:true,totalMinor:12345}}),123.45));
test("failed multi-country tax returns taxable amount only",()=>assert.equal(computeTotal({items:[{quantity:1,rate:100}],discount:10,discountType:"fixed",globalTaxCalculation:{status:"verified",ok:false}}),90));
test("India legacy tax continues using line-item GST",()=>assert.equal(computeTotal({items:[{quantity:2,rate:100,gstRate:18}],taxRate:18,discount:0,discountType:"fixed",globalTaxCalculation:{status:"india_legacy",ok:true,totalMinor:99999}}),236));
test("local and international phone formats are normalized",()=>{
 assert.equal(normalizePhone("9876543210"),"919876543210");
 assert.equal(normalizePhone("09876543210"),"919876543210");
 assert.equal(normalizePhone("+1 202 555 0123"),"12025550123");
 assert.equal(normalizePhone("123"),null);
});
test("national invoice recipient numbers use the active workspace country", () => {
 const cases = [
  ["IN", "09876543210", "919876543210"],
  ["US", "(202) 555-0123", "12025550123"],
  ["GB", "020 7946 0018", "442079460018"],
  ["AE", "050 123 4567", "971501234567"],
  ["CA", "416 555 0102", "14165550102"],
  ["AU", "0412 345 678", "61412345678"],
  ["SG", "8123 4567", "6581234567"],
 ];
 for (const [country, phone, expected] of cases) assert.equal(normalizePhone(phone, country), expected);
 assert.equal(normalizePhone("0044 20 7946 0018", "IN"), "442079460018");
 assert.equal(normalizePhone("81234567", "ZZ"), null);
 assert.equal(normalizePhone("555-CALL-NOW", "US"), null);
});
test("date and currency format helpers preserve existing behavior",()=>{
 assert.equal(dateLabel(""),"—");
 assert.match(dateLabel("2026-11-30"),/2026/);
 assert.equal(typeof money(100,"INR"),"string");
});
