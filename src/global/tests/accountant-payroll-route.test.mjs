import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../../lib/roles.js", import.meta.url), "utf8")
  .replace('import { useAuth } from "@/lib/AuthContext";', '');
const { canAccessRoute } = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('payroll review route only admits the owner and existing accountant role',()=>{
  for(const role of ['admin','accountant']) assert.equal(canAccessRoute(role,'/workspace/payroll'),true);
  for(const role of ['employee','storekeeper','unknown']) assert.equal(canAccessRoute(role,'/workspace/payroll'),false);
  assert.equal(canAccessRoute('accountant','/team-management'),false);
});
