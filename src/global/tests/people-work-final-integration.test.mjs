import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../../App.jsx");
const nav = read("../../components/MobileWorkspaceNav.jsx");
const team = read("../../components/team/WorkspaceTeamProvider.jsx");
const hr = read("../../components/workspace/hr/WorkspaceHRManagement.jsx");
const payroll = read("../../components/workspace/WorkspaceHR.jsx");
const tasks = read("../../components/workspace/tasks/WorkspaceTasks.jsx");
const approvals = read("../../components/workspace/WorkspaceApprovals.jsx");

test("People & Work modules are registered as protected workspace routes", () => {
  for (const route of [
    "/workspace/hr",
    "/workspace/payroll",
    "/workspace/tasks",
    "/workspace/approvals",
  ]) {
    assert.ok(app.includes(`path="${route}"`), `missing route: ${route}`);
  }
  assert.match(app, /const WorkspaceApprovals = lazy\(/);
  assert.match(app, /const WorkspacePayroll = lazy\(/);
});

test("desktop and mobile workspace navigation expose the shared Approvals destination", () => {
  assert.match(nav, /to: "\/workspace\/approvals"/);
  assert.match(nav, /\["\/workspace\/approvals", "approvals"\]/);
});

test("Team & Roles membership remains the shared identity source", () => {
  assert.match(team, /useTeamSnapshotQuery\(\)/);
  assert.match(team, /workspace-team/);
  assert.match(team, /WorkspaceMember\.subscribe/);
});

test("HR keeps employee identity separate from optional login membership", () => {
  assert.match(hr, /main_workspace_hr_can_manage/);
  assert.match(hr, /main_workspace_hr_lifecycle_command/);
  assert.match(hr, /user_id/);
  assert.match(hr, /main_workspace_hr_command/);
});

test("Payroll remains country-gated and uses the existing HR command path", () => {
  assert.match(payroll, /main_workspace_hr_command/);
  assert.match(payroll, /country==="AE"/);
  assert.match(payroll, /country!=="IN"/);
  assert.match(payroll, /WorkspaceUAEPayroll/);
  assert.match(payroll, /Request payroll approval/);
  assert.match(payroll, /Posted to Books/);
});

test("Tasks retain linked-record and opt-in invoice follow-up integration", () => {
  assert.match(tasks, /linked_entity_type/);
  assert.match(tasks, /set_invoice_followups/);
  assert.match(tasks, /main_workspace_task_command/);
});

test("Approvals reuses the shared server workflow for decisions and policy", () => {
  assert.match(approvals, /functions\.invoke\("workspace-approvals"/);
  assert.match(approvals, /action: "request\.decide"/);
  assert.match(approvals, /action: "policy\.save"/);
  assert.match(approvals, /main_workspace_permission_delegation_create/);
});
