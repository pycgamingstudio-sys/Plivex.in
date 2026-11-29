import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const panel = fs.readFileSync(
  new URL("../../components/workspace/WorkspaceBankAccounting.jsx", import.meta.url),
  "utf8",
);

test("finance panel exposes period lifecycle controls through server RPCs", () => {
  assert.match(panel, /main_workspace_create_accounting_period/);
  assert.match(panel, /main_workspace_close_accounting_period/);
  assert.match(panel, /workspace_accounting_periods/);
  assert.match(panel, /Review & close/);
  assert.match(panel, /period_has_open_items/);
});

test("only admins and accountants are offered period creation and close actions", () => {
  assert.match(panel, /\{\["admin","accountant"\]\.includes\(user\?\.role\)&&<form onSubmit=\{createPeriod\}/);
  assert.match(panel, /p\.status==="open"&&\["admin","accountant"\]\.includes\(user\?\.role\)&&<button/);
});
