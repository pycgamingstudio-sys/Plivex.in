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

test("bank dates are interpreted only using the selected order", () => {
  const csv = "Date,Description,Amount\n02/03/2026,Receipt,50\n29/02/2024,Leap day,30\n29/02/2026,Invalid,3";
  assert.equal(parseBankStatementImport(csv).summary.rejected,3);
  const dmy = parseBankStatementImport(csv,{dateFormat:"dmy"});
  assert.deepEqual(dmy.rows.map(row=>row.date),["2026-03-02","2024-02-29"]);
  assert.equal(dmy.summary.rejected,1);
  const mdy = parseBankStatementImport(csv,{dateFormat:"mdy"});
  assert.equal(mdy.rows[0].date,"2026-02-03");
  assert.equal(mdy.summary.rejected,2);
});

test("equivalent normalized bank dates do not import the same reference twice", () => {
  const csv = "Date,Description,Amount,Reference\n2026-05-17,Rent,-250,A\n17-05-2026,Rent,-250,A";
  const result = parseBankStatementImport(csv,{dateFormat:"dmy"});
  assert.equal(result.summary.accepted,1);
  assert.equal(result.summary.duplicate,1);
});
