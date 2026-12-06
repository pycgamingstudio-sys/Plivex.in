import test from "node:test";
import assert from "node:assert/strict";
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
