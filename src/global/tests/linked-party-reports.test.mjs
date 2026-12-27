import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const sql = readFileSync(new URL("../../../supabase/migrations/20261227110000_linked_party_reports.sql",import.meta.url),"utf8");
const panel = readFileSync(new URL("../../components/workspace/WorkspaceBankAccounting.jsx",import.meta.url),"utf8");

test("both linked reports require a workspace role, explicit ledger link and active accounting membership",()=>{
  const reports=sql.split("CREATE OR REPLACE FUNCTION").slice(1);
  assert.equal(reports.length,2);
  for(const report of reports){
    const guard=report.split("with payment_totals")[0];
    assert.match(guard,/public\.has_ws_role[\s\S]+public\.main_workspace_linked_ledger_id\(p_workspace_id,v_user\)[\s\S]+m\.user_id=v_user and m\.status='active'[\s\S]+m\.role::text in \('owner','admin','manager','accountant'\)/);
    assert.doesNotMatch(guard,/regexp_replace/i);
  }
});

test("issued credits without bills stay visible and currency scoped",()=>{
  assert.match(sql,/full join credits c on a.supplier_id=c.supplier_id and a.currency_code=c.currency_code/);
  assert.match(panel,/Unused credit/);
  assert.match(panel,/Linked ledger/);
  assert.match(panel,/Open customer invoices/);
  assert.doesNotMatch(panel,/currentReports\?\.balances.unlinked&&currentReports\?\.aging.unlinked \?/);
});
