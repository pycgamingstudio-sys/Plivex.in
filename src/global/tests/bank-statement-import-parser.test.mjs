import test from "node:test";
import assert from "node:assert/strict";
import { parseBankStatementImport } from "../banking/statement-import.js";

test("statement import reports accepted, duplicate, rejected and review-required counts", () => {
  const result = parseBankStatementImport(
    "Date,Description,Amount,Type,Reference\n" +
    "2026-11-01,Customer receipt,100,CR,UTR-1\n" +
    "2026-11-01,Customer receipt,100,CR,UTR-1\n" +
    "2026-11-01,Rent,50,DR,\n" +
    "2026-11-01,Rent,50,DR,\n" +
    "not-a-date,Invalid,10,CR,UTR-3\n",
  );
  assert.equal(result.summary.accepted, 2);
  assert.equal(result.summary.duplicate, 2);
  assert.equal(result.summary.rejected, 1);
  assert.equal(result.summary.reviewRequired, 1);
  assert.equal(result.errors.length, 3);
  assert.match(result.errors[1].reason, /fingerprint/);
});
