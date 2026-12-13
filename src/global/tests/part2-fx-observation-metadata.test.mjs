import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const migration=readFileSync(new URL("../../../supabase/migrations/20261130247000_part2_fx_observation_metadata.sql",import.meta.url),"utf8");
test("FX rates retain observation timestamp and rate type",()=>{
 assert.match(migration,/rate_type text not null default 'manual'/);
 assert.match(migration,/observed_at timestamptz not null default now\(\)/);
 assert.match(migration,/rate_type in \('manual','spot','invoice','settlement','period_end'\)/);
});
test("journal and invoice snapshots persist rate source, date, type and observation timestamp",()=>{
 assert.match(migration,/fx_rate_type/);
 assert.match(migration,/fx_rate_observed_at/);
 assert.match(migration,/r\.rate_type,r\.observed_at/);
 assert.match(migration,/new\.fx_rate_type:=v_rate_type/);
 assert.match(migration,/new\.fx_rate_observed_at:=v_observed_at/);
});
test("same-date FX values cannot be overwritten",()=>{
 assert.match(migration,/on conflict\(workspace_id,from_currency,to_currency,effective_date\) do nothing/);
 assert.match(migration,/fx_rate_immutable_use_new_effective_date/);
});
