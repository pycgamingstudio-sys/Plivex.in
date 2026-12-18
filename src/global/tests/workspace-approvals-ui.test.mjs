import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const component = readFileSync(new URL("../../components/workspace/WorkspaceApprovals.jsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../../App.jsx", import.meta.url), "utf8");
const nav = readFileSync(new URL("../../components/MobileWorkspaceNav.jsx", import.meta.url), "utf8");

test("Approvals workspace uses the authenticated shared approval API", () => {
  assert.match(component, /functions\.invoke\("workspace-approvals"/);
  assert.match(component, /action: "request\.list"/);
  assert.match(component, /action: "request\.decide"/);
  assert.match(component, /action: "policy\.list"/);
  assert.match(component, /action: "policy\.save"/);
  assert.match(component, /requestId: request\.id/);
});

test("Approvals workspace exposes bounded sequential policies and decision notes", () => {
  assert.match(component, /levels\.length < 5/);
  assert.match(component, /maxLength=\{1000\}/);
  assert.match(component, /"admin", "manager", "accountant"/);
  assert.match(component, /"employee", "storekeeper"/);
});

test("Approvals route is reachable from workspace navigation", () => {
  assert.match(app, /path="\/workspace\/approvals"/);
  assert.match(nav, /to: "\/workspace\/approvals"/);
  assert.match(nav, /\["\/workspace\/approvals", "approvals"\]/);
});

test("approval policy form includes expiry and permission-scoped configuration", () => {
  assert.ok(component.includes("expiresAfterHours: Number(expiresAfterHours)"));
  assert.ok(component.includes("Loading approval queue"));
  assert.ok(component.includes("setCanConfigure(!policyResult.loadError)"));
});

test("Approvals workspace exposes temporary permission delegation with early revocation", () => {
  assert.ok(component.includes("main_workspace_permission_delegation_list"));
  assert.ok(component.includes("main_workspace_permission_delegation_create"));
  assert.ok(component.includes("main_workspace_permission_delegation_revoke"));
  assert.ok(component.includes("expires_at"));
  assert.ok(component.includes("approval.decide"));
});
