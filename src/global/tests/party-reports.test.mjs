import test from "node:test";
import assert from "node:assert/strict";
import { readPartyReport } from "../../lib/partyReports.mjs";

test("empty ledgers are valid and scoped to the requested workspace", async () => {
  const data = { accounts_receivable: [], accounts_payable: [] };
  const result = await readPartyReport(async (name, args) => {
    assert.equal(name, "balances");
    assert.deepEqual(args, { p_workspace_id: "ws" });
    return data;
  }, "balances", "ws");
  assert.equal(result.data, data);
});

test("only explicit membership failures show an access message", async () => {
  for (const reason of ["forbidden", "workspace_membership_required", "global_workspace_membership_required"]) {
    const result = await readPartyReport(async () => { throw new Error(reason); });
    assert.match(result.message, /permissions|membership/);
    assert.ok(!result.retry);
  }
});

test("temporary and incomplete responses offer retry without exposing internal errors", async () => {
  for (const read of [async () => { throw new Error("private details"); }, async () => null, async () => ({ accounts_payable: [] })]) {
    const result = await readPartyReport(read);
    assert.equal(result.retry, true);
    assert.doesNotMatch(result.message, /private|membership|permission/);
  }
});
