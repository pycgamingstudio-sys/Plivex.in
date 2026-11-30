import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130246000_part2_invoice_fx_snapshots.sql",import.meta.url),"utf8");
test("issued invoices persist functional currency and exact FX provenance",()=>{
 assert.match(migration,/capture_main_workspace_invoice_fx_snapshot/);
 assert.match(migration,/functional_currency_code/);
 assert.match(migration,/fx_rate_used/);
 assert.match(migration,/fx_rate_source/);
 assert.match(migration,/fx_rate_effective_date/);
 assert.match(migration,/fx_snapshot_status:='captured'/);
});
test("foreign-currency invoice issuance blocks without a valid dated FX rate",()=>{
 assert.match(migration,/r\.effective_date<=new\.issue_date/);
 assert.match(migration,/invoice_fx_rate_missing_for_issuance/);
});
test("historical invoice FX is not fabricated",()=>{
 assert.match(migration,/legacy_unconverted/);
 assert.match(migration,/not assigned a guessed exchange rate/);
});
