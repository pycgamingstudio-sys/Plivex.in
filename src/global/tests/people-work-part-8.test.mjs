import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const audit = read("../../../docs/PEOPLE_WORK_FINAL_PART_8.md");
const progress = read("../../../docs/PEOPLE_WORK_PROGRESS.md");
const app = read("../../App.jsx");
const nav = read("../../components/MobileWorkspaceNav.jsx");
const team = read("../../components/team/WorkspaceTeamProvider.jsx");
const hr = read("../../components/workspace/hr/WorkspaceHRManagement.jsx");
const payroll = read("../../components/workspace/WorkspaceHR.jsx");
const tasks = read("../../components/workspace/tasks/WorkspaceTasks.jsx");
const approvals = read("../../components/workspace/WorkspaceApprovals.jsx");
const peopleWorkPage = read("../../pages/WorkspacePeopleWork.jsx");

test("Part 8 final audit documents every module and release boundary", () => {
  for (const section of [
    "### Team & Roles",
    "### HR",
    "### Payroll",
    "### Tasks & Projects",
    "### Approvals",
    "## Part 8 acceptance checklist",
    "## Release boundary",
    "No Part 9 is planned.",
  ]) assert.ok(audit.includes(section), `missing final audit section: ${section}`);
  assert.match(progress, /\| 8 \| Ultimate final audit & hardening ledger \|/);
});

test("all People & Work destinations remain registered and discoverable", () => {
  for (const route of [
    "/workspace/hr",
    "/workspace/payroll",
    "/workspace/tasks",
    "/workspace/approvals",
    "/workspace/people-work",
  ]) assert.ok(app.includes(`path="${route}"`), `missing route: ${route}`);
  assert.match(nav, /to: "\/workspace\/approvals"/);
});

test("final integration preserves canonical membership and server command boundaries", () => {
  assert.match(team, /useTeamSnapshotQuery\(\)/);
  assert.match(hr, /main_workspace_hr_lifecycle_command/);
  assert.match(payroll, /main_workspace_hr_command/);
  assert.match(tasks, /main_workspace_task_command/);
  assert.match(approvals, /functions\.invoke\("workspace-approvals"/);
  assert.match(approvals, /action: "request\.decide"/);
});

test("the final audit does not advertise unsupported payroll or workflow capabilities", () => {
  for (const boundary of [
    "no compliant SIF generation",
    "automatic leave accrual",
    "full India progressive TDS/state professional-tax coverage",
    "a complete portal",
    "Shared approval gates are not yet added to every HR lifecycle",
  ]) assert.ok(audit.includes(boundary), `missing explicit limitation: ${boundary}`);
});

test("the hub links six tools without internal release instructions", () => {
  for (const path of [
    "/team-management",
    "/workspace/hr",
    "/workspace/payroll",
    "/workspace/tasks",
    "/workspace/approvals",
  ]) assert.ok(peopleWorkPage.includes(path), `hub is missing a working module destination: ${path}`);
  for (const heading of [
    "The integration contract",
    "Capability boundaries",
    "Final acceptance gate",
    "Release and production boundary",
    "One workforce. Six connected capabilities.",
  ]) assert.ok(!peopleWorkPage.includes(heading), `internal heading exposed: ${heading}`);
  assert.ok(peopleWorkPage.includes('"/workspace/messages"'));
  assert.match(peopleWorkPage, /<Link key=\{to\} to=\{to\}/);
  assert.match(peopleWorkPage, /without a login/);
  assert.match(peopleWorkPage, /focus-visible:outline/);
});
