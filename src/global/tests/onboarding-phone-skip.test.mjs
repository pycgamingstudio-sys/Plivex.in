import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../components/global/UnifiedWorkspaceOnboarding.jsx", import.meta.url), "utf8");

test("phone skip and continue share validation but save different phone values", () => {
  assert.match(source, /next\(true\)[^\n]+Skip mobile number/);
  assert.match(source, /next\(\)[^\n]+Continue/);
  const next = source.slice(source.indexOf("const next = (skipPhone"), source.indexOf("const createWorkspace"));
  assert.match(next, /!validGstin\(taxNumber\)[\s\S]*if \(skipPhone\) setPhone\(""\)/);
  assert.match(next, /checkpoint\(user.id,scope,\{\.\.\.snapshot,phone:skipPhone \? "" : phone,step:step\+1\}/);
});
