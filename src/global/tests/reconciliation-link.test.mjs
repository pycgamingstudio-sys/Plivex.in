import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("reconciliation deep link reaches the guarded Main Workspace bank statement page", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const routes = read("../../App.jsx");
  assert.ok(routes.includes('<Route path="/workspace/reconciliation" element={<Navigate to="/platform/finance/bank-accounting" replace />} />'));
  const platform = routes.indexOf('path="/platform/:group/:tool"');
  const guard = routes.lastIndexOf('<RoleGuard', platform);
  assert.ok(guard >= 0 && platform > guard);
  const tools = read("../../pages/WorkspacePlatformPage.jsx");
  assert.match(tools, /toolParam==="bank-accounting"&&<WorkspaceBankAccounting/);
  assert.match(read("../../components/workspace/WorkspaceBankAccounting.jsx"), /Bank statement import & reconciliation/);
});
