import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overdueTasks, todayForWorkspace } from "../../components/workspace/tasks/taskModel.mjs";
import { taskIntent, validateTaskAction } from "../../../supabase/functions/_shared/assistant-task-tools.mjs";
import { ASSISTANT_WRITE_TOOLS } from "../../../supabase/functions/_shared/assistant-tool-registry.mjs";

test("overdue status uses the workspace calendar and omits completed or undated work", () => {
  const moment = new Date("2026-12-06T20:00:00Z");
  assert.equal(todayForWorkspace("IN", moment), "2026-12-07");
  assert.equal(todayForWorkspace("US", moment), "2026-12-06");
  assert.deepEqual(overdueTasks([
    { id: 1, due_date: "2026-12-06", status: "doing" },
    { id: 2, due_date: "2026-12-07", status: "todo" },
    { id: 3, due_date: "2026-12-02", status: "done" },
    { id: 4, status: "todo" },
  ], "2026-12-07").map(task => task.id), [1]);
});

test("Nova prepares a task draft and refuses extra executable fields", () => {
  assert.deepEqual(taskIntent("Task banao: Call Mira"), { tool: "create_task", title: "Call Mira" });
  assert.equal(taskIntent("Mere overdue tasks").tool, "summarize_overdue");
  assert.equal(taskIntent("List my tasks").tool, "list_my_tasks");
  assert.equal(taskIntent("Delete my tasks"), null);
  assert.equal(validateTaskAction({ payload: { title: "Call Mira", assignee: "someone" } }), null);
  assert.deepEqual(validateTaskAction({ payload: { title: " Call Mira " } }),
    { type: "create_task", payload: { title: "Call Mira" } });
  assert.equal(ASSISTANT_WRITE_TOOLS.create_task.approval, "user_confirmation");
});

test("project execution UI is wired to the protected milestone and dependency commands", () => {
  const panel = readFileSync(new URL("../../components/workspace/tasks/ProjectExecutionPanel.jsx", import.meta.url), "utf8");
  for (const action of ["create_milestone", "set_milestone_status", "add_dependency", "remove_dependency", "rename_project", "archive_project"]) {
    assert.ok(panel.includes('"'+action+'"'), "Missing project execution action: " + action);
  }
  assert.ok(panel.includes("main_workspace_project_execution"));
  assert.ok(panel.includes("Project progress"));
  assert.ok(panel.includes("Confirm archive"));
  assert.doesNotMatch(panel, /window\.(?:alert|confirm|prompt)\s*\(/);
});

test("project execution migration guards dependency cycles and limits workload visibility", () => {
  const migration = readFileSync(new URL("../../../supabase/migrations/20261217200000_people_work_tasks_projects_engine.sql", import.meta.url), "utf8");
  assert.match(migration, /with recursive chain/i);
  assert.match(migration, /same active project/i);
  assert.match(migration, /v_manage or m\.user_id=v_actor/i);
  assert.match(migration, /business_task_link_visible/);
  assert.match(migration, /create policy workspace_task_dependencies_read/i);
});

test("task directory pages past the initial 200 records", () => {
  const page = readFileSync(new URL("../../components/workspace/tasks/WorkspaceTasks.jsx", import.meta.url), "utf8");
  assert.match(page, /\.range\(page \* 200, page \* 200 \+ 199\)/);
  assert.match(page, /Load next 200 tasks/);
});
