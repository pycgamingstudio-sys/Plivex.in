import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const ui=readFileSync(new URL("../../components/workspace/WorkspaceAccountingReports.jsx",import.meta.url),"utf8");
test("general ledger account resolution happens before busy state is set",()=>{
 const start=ui.indexOf("const loadLedger=async()=>");
 const end=ui.indexOf("\n };",start);
 const body=ui.slice(start,end);
 assert.ok(body.indexOf("selectedAccount=accounts.find")<body.indexOf("setBusy(true)"));
 assert.match(body,/if\(!selectedAccount\?\.id\).*return/);
});
