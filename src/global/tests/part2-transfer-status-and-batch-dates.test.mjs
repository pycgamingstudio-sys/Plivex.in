import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130243000_part2_transfer_in_transit_and_batch_quality.sql",import.meta.url),"utf8");
test("legacy transfer status constraint is expanded for staged states",()=>{
 assert.match(migration,/drop constraint if exists stock_transfers_status_check/);
 assert.match(migration,/status in \('draft','in_transit','partially_received','completed','cancelled'\)/);
});
test("transfer transit preserves valid manufacture and expiry chronology",()=>{
 assert.match(migration,/check\(expires_on is null or manufactured_on is null or expires_on>=manufactured_on\)/);
});
