import {test} from "node:test";
import assert from "node:assert/strict";
import {scheduleIssue} from "../../components/workspace/payroll/scheduleValidation.mjs";

const rules = (side, ...limits) => ({
  employee:{}, employer:{},
  [side]:{sample:{bands:limits.map(to => ({to}))}},
});

test("one month and twelve inclusive months are valid across a year boundary", () => {
  assert.equal(scheduleIssue("2026-07","2026-07",rules("employee")), "");
  assert.equal(scheduleIssue("2026-07","2027-06",rules("employee","99.95","100")), "");
});

test("reject missing months, reversed months and a thirteenth month", () => {
  for (const end of ["", "2026-13", "2026-06", "2027-07"]) {
    assert.ok(scheduleIssue("2026-07",end,rules("employer")));
  }
});

test("band ceilings increase numerically on both sides of payroll", () => {
  for (const side of ["employee","employer"]) {
    for (const last of ["0","8","9.00","oops"]) {
      assert.match(scheduleIssue("2026-01","2026-12",rules(side,"9",last)),new RegExp(side));
    }
  }
});
