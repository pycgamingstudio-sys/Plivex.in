import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaStatisticalCashflowForecast } from "./assistant-statistical-cashflow-forecast.mjs";

const history = (currency = "INR") => Array.from({ length: 6 }, (_, index) => ({
  month: "2026-" + String(index + 1).padStart(2, "0") + "-01",
  currency,
  net_movement: 1000 + index * 100,
  transaction_count: 20,
  unmatched_count: 1,
}));

test("builds a currency-separated experimental forecast from six completed consecutive months", () => {
  const result = buildNovaStatisticalCashflowForecast({ movements: history(), asOfDate: "2026-07-15" });
  assert.equal(result.status, "experimental");
  assert.equal(result.forecasts.length, 1);
  assert.equal(result.forecasts[0].forecast.length, 3);
  assert.equal(result.forecasts[0].forecast[0].month, "2026-07-01");
  assert.equal(result.forecasts[0].sample_months, 6);
  assert.equal(result.forecasts[0].backtest_count, 3);
  assert.ok(result.forecasts[0].forecast[0].lower_bound <= result.forecasts[0].forecast[0].projected_net_movement);
  assert.ok(result.forecasts[0].forecast[0].upper_bound >= result.forecasts[0].forecast[0].projected_net_movement);
});

test("does not turn missing months or the current partial month into zero-valued actuals", () => {
  const gaps = history().filter((row) => row.month !== "2026-03-01");
  assert.equal(buildNovaStatisticalCashflowForecast({ movements: gaps, asOfDate: "2026-07-15" }).forecasts[0].status, "insufficient_history");
  assert.equal(buildNovaStatisticalCashflowForecast({ movements: history(), asOfDate: "2026-06-15" }).forecasts[0].status, "insufficient_history");
});

test("keeps currencies separate and flags weak statement matching coverage", () => {
  const rows = [...history("INR"), ...history("USD").map((row) => ({ ...row, unmatched_count: 10 }))];
  const result = buildNovaStatisticalCashflowForecast({ movements: rows, asOfDate: "2026-07-15" });
  assert.equal(result.forecasts.length, 2);
  assert.equal(result.forecasts.find((row) => row.currency === "INR").status, "experimental");
  assert.equal(result.forecasts.find((row) => row.currency === "USD").status, "review_required");
});

test("rejects invalid dates and malformed currencies", () => {
  assert.equal(buildNovaStatisticalCashflowForecast({ movements: history(), asOfDate: "not-a-date" }).status, "unavailable");
  const rows = history().map((row) => ({ ...row, currency: "INR;USD" }));
  assert.equal(buildNovaStatisticalCashflowForecast({ movements: rows, asOfDate: "2026-07-15" }).status, "insufficient_history");
});

import {cashHorizon,cashSensitivity} from "./assistant-statistical-cashflow-forecast.mjs";
test("no projection from stale, duplicate or inconsistent statement months",()=>{
  const data=history();
  for(const [date,rows] of [["2026-08-01",data],["2026-07-01",[...data,data[0]]],["2026-07-01",data.map(r=>({...r,unmatched_count:21}))]]){
    assert.equal(buildNovaStatisticalCashflowForecast({movements:rows,asOfDate:date}).forecasts[0].forecast,undefined);
  }
});
test("long-term sensitivity uses separate currencies, periods and no invented opening balance",()=>{
  const snapshot={ok:true,as_of_date:"2026-07-01",actual_cash_movements:[...history(),...history("USD")]};
  assert.match(cashSensitivity(snapshot,cashHorizon("cash flow forecast for the next 6 months")),/INR · 6,000.00 \/ 7,500.00 \/ 9,000.00/);
  assert.match(cashSensitivity(snapshot,cashHorizon("agle 12 mahine ka cash flow batao")),/USD · 12,000.00 \/ 15,000.00 \/ 18,000.00/);
  assert.doesNotMatch(cashSensitivity({...snapshot,ok:false},cashHorizon("12-month cashflow forecast")),/15,000/);
  assert.equal(cashHorizon("12-month cashflow forecast and pay Ravi"),null);
});
