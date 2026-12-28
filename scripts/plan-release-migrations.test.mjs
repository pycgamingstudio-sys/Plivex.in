import test from "node:test";
import assert from "node:assert/strict";
import {parseMigrationLedger,planReleaseMigrations} from "./plan-release-migrations.mjs";

const migration=(version,name,kind="migration")=>({version,name,kind,path:`${kind}/${version}_${name}.sql`});

test("plan separates archived SQL, exact identity, renamed metadata and historical gaps",()=>{
  const ledger=parseMigrationLedger("20261129000100|cash_a\n20261129000200|recovered\n20261129000400|legacy_name\n20261129000500|current\n");
  const sources=[migration("20261129000100","cash_a"),migration("20261129000100","follow_up"),migration("20261129000200","recovered","archive"),
    migration("20261129000300","historical_missing"),migration("20261129000401","legacy_name"), migration("20261129000500","current"),
    migration("20261129000600","fresh")];
  const plan=planReleaseMigrations({ledger,sources,aliases:[{remote_version:"20261129000400",name:"legacy_name",local_path:sources[4].path,normalized_sql_match:false}]});
  assert.equal(plan.collisions.length,1);
  assert.equal(plan.collisions[0].recordedName,"cash_a");
  assert.equal(plan.applied[1].status,"exact_identity");
  assert.equal(plan.applied[2].status,"archived_drift");
  assert.deepEqual(plan.candidates.map(x=>x.reason),["version_collision","version_collision","historical_version_missing","review_archived_alias","newer_than_ledger"]);
  assert.equal(plan.candidates.some(x=>x.kind==="archive"),false);
});

test("version disagreement, unknown names and basenames never resolve a migration by themselves",()=>{
  const ledger=parseMigrationLedger("20261130000100|another_name\n20261130000200|old_alias\n20261130000300|\n");
  const plan=planReleaseMigrations({ledger,sources:[migration("20261130000100","real_name"),migration("20261130000301","old_alias")]});
  assert.deepEqual(plan.candidates.map(x=>x.reason),["version_name_mismatch","name_found_under_another_version"]);
  assert.deepEqual(plan.applied.map(x=>x.status),["unmapped","basename_only","unmapped"]);
});

test("malformed input and duplicate versions are rejected without echoing input",()=>{
  for(const value of ["", "20261130000100|name|arbitrary", "20261130000100|some name", "20261130000100|x\n20261130000100|y"]) {
    assert.throws(()=>parseMigrationLedger(value),{message:/^Invalid or duplicate migration metadata at line [12]\.$/});
  }
});

test("identifies byte-matched SQL under another version without resolving a version conflict", () => {
  const digest = "a".repeat(64);
  const ledger = parseMigrationLedger("20261129000100|remote_name\n20261129000300|other\n", new Map([["20261129000100", digest]]));
  const alias = { ...migration("20261129000200", "different_name"), digest };
  const conflict = { ...migration("20261129000300", "local_name"), digest };
  const report = planReleaseMigrations({ ledger, sources: [alias, conflict] });
  assert.deepEqual(report.exactSqlAliases, [{ path: alias.path, recordedVersion: "20261129000100" }]);
  assert.deepEqual(report.candidates.map(item => item.reason), ["version_name_mismatch"]);
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

test("different ordering guards remain visible for review when archived SQL matches the live ledger",()=>{
  function read(path, kind) {
    const [,version,name] = /\/(\d+)_(.+)\.sql$/.exec(path);
    const sql = readFileSync(new URL("../"+path,import.meta.url),"utf8");
    const digest = createHash("sha256").update(sql.trim()).digest("hex");
    return { version,name,path,kind,digest };
  }
  const local = read("supabase/migrations/202610280004_fix_overlapping_subscription_tier_priority.sql","migration");
  const archive = read("supabase/recovered_remote_migrations/20261028030245_prioritize_effective_subscription.sql","archive");
  const ledger = {version:archive.version,name:archive.name,digest:archive.digest};
  const check = (row,source,copy)=>planReleaseMigrations({ledger:[row],sources:[source,...(copy?[copy]:[])]}).candidates[0];
  const pair = check(ledger,local,archive);
  assert.equal(pair.reason,"review_archived_alias");
  assert.equal(pair.recordedVersion,archive.version);
  assert.equal(pair.archivePath,archive.path);
  for(const entry of [
    check({...ledger,digest:undefined},local,archive),
    check({...ledger,name:"other"},local,archive),
    check(ledger,{...local,digest:"changed"},archive),
    check(ledger,local,{...archive,digest:"changed"}),
    check(ledger,local,null)
  ]) assert.equal(entry.reason,"historical_version_missing");
  const collision=planReleaseMigrations({ledger:[ledger],sources:[local,archive,{...local,name:"different"}]});
  assert.equal(collision.candidates[0].reason,"version_collision");
});
