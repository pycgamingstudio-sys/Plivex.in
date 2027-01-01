import { createNovaAdapter } from "@/lib/novaAdapter";
import { loadPlivexOverview } from "./plivexOverview";
import { loadTasks, searchAll, loadActivity, loadSetup } from "./plivexPhase2";
import { classifyNovaScheduledPrompt, nextNovaRunAt } from "../../shared/nova-schedule-utils.mjs";
import { normalizeNovaConfirmationResult } from "./confirmation-result.mjs";

export function createPlivexNovaUiAdapter({ workspaceId, userId, countryCode }) {
  const backend = createNovaAdapter({ workspaceId, userId, countryCode });
  const pending = new Map();

  return {
    isDemo: false,
    countryCode,
    tasks: () => loadTasks({ workspaceId }),
    search: (query) => searchAll({ workspaceId, query }),
    activity: () => loadActivity({ workspaceId }),
    setup: () => loadSetup({ workspaceId }),
    async overview() {
      return loadPlivexOverview({ workspaceId, countryCode });
    },
    listChats: backend.listChats,
    getChat: backend.getChat,
    searchMessages: backend.searchMessages,
    saveChat: backend.saveChat,
    listProjects: backend.listProjects,
    async saveProject(project) {
      return backend.saveProject(project);
    },
    listMemory: backend.listMemory,
    async saveMemory(memory) {
      return backend.saveMemory({ ...memory, scope: memory.scope || "personal" });
    },
    deleteMemory: backend.deleteMemory,
    async listSchedules() {
      const rows = await backend.listSchedules();
      return rows.map((task) => ({
        id: task.id,
        prompt: task.prompt,
        when: task.schedule_kind === "weekly" ? "Every Monday, " + (task.metadata?.localTime || "09:00")
          : task.schedule_kind === "monthly" ? "1st of every month, " + (task.metadata?.localTime || "09:00")
          : "Every day, " + (task.metadata?.localTime || "09:00"),
        enabled: Boolean(task.enabled),
        schedule_kind: task.schedule_kind,
        timezone: task.timezone,
        metadata: task.metadata || {},
        next_run_at: task.next_run_at || null,
        approval_required: task.approval_required,
        last_status: task.last_status,
        last_run_at: task.last_run_at,
        project_id: task.project_id,
        history: (task.runs || []).map(run=>({at:run.created_at,status:run.status})),
      }));
    },
    async saveSchedule(schedule) {
      if (schedule.enabled && !classifyNovaScheduledPrompt(schedule.prompt)) {
        throw new Error("Scheduled tasks are limited to read-only business reports. Write actions always require your approval.");
      }
      const schedule_kind = schedule.schedule_kind || (schedule.when.includes("Monday") ? "weekly"
        : schedule.when.includes("month") ? "monthly" : "daily");
      const timezone = schedule.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const metadata = schedule.metadata || { localTime: "09:00", weekday: 1, dayOfMonth: 1 };
      return backend.saveSchedule({
        id: schedule.id,
        prompt: schedule.prompt,
        schedule_kind,
        timezone,
        metadata,
        next_run_at: schedule.enabled ? nextNovaRunAt({ schedule_kind, timezone, metadata }) : null,
        enabled: schedule.enabled,
        approval_required: schedule.approval_required ?? false,
        project_id: schedule.project_id,
        last_run_at: schedule.last_run_at,
        last_status: schedule.enabled ? "scheduled" : "paused",
      });
    },
    deleteSchedule: backend.deleteSchedule,
    submitFeedback: backend.submitFeedback,
    listAgentWorkflows: backend.listAgentWorkflows,
    createAgentWorkflow: backend.createAgentWorkflow,
    getAgentWorkflow: backend.getAgentWorkflow,
    runAgentWorkflow: backend.runAgentWorkflow,
    cancelAgentWorkflow: backend.cancelAgentWorkflow,
    approveAgentWorkflow: backend.approveAgentWorkflow,
    async *stream(chatId, messages, files, signal, projectId) {
      if (!chatId) throw new Error("A Nova conversation is required.");
      if (files.length > 1) {
        throw new Error("Please attach one image, PDF or audio file at a time.");
      }
      const queue = [];
      let wake = null;
      let settled = false;
      let failure = null;
      let result = null;
      const task = backend.ask(messages, files, signal, (partial) => {
        queue.push(String(partial || ""));
        if (wake) { const resume = wake; wake = null; resume(); }
      }, projectId || null).then((value) => {
        result = value;
        settled = true;
        if (wake) { const resume = wake; wake = null; resume(); }
      }).catch((error) => {
        failure = error;
        settled = true;
        if (wake) { const resume = wake; wake = null; resume(); }
      });
      let sent = "";
      while (!settled || queue.length) {
        if (signal.aborted) throw new DOMException("Request stopped", "AbortError");
        if (!queue.length) {
          await new Promise((resolve) => { wake = resolve; });
          continue;
        }
        const partial = queue.shift();
        if (partial.startsWith(sent)) {
          const delta = partial.slice(sent.length);
          if (delta) yield { type: "text", delta };
          sent = partial;
        } else if (partial !== sent) {
          yield { type: "replace", text: partial };
          sent = partial;
        }
      }
      await task;
      if (failure) throw failure;
      if (signal.aborted) throw new DOMException("Request stopped", "AbortError");
      const finalText = String(result?.reply || "");
      if (finalText.startsWith(sent)) {
        const delta = finalText.slice(sent.length);
        if (delta) yield { type: "text", delta };
      } else if (finalText && finalText !== sent) {
        yield { type: "replace", text: finalText };
      }
      // WIRE-4: render only blocks produced by assistant-chat from verified workspace queries.
      for (const block of Array.isArray(result?.blocks) ? result.blocks : []) yield { type: "block", block };
      if (Array.isArray(result?.suggestions) && result.suggestions.length) {
        yield { type: "block", block: { type: "actions", items: result.suggestions.slice(0, 4).map((item) => ({ label: String(item.label || "").slice(0, 48), prompt: String(item.prompt || item.label || "") })) } };
      }
      const actions = result?.pendingActions || (result?.pendingAction ? [result.pendingAction] : []);
      if (actions.length) {
        const id = crypto.randomUUID();
        const idempotencyKey = result.idempotencyKey || result.pendingAction?.idempotencyKey || null;
        pending.set(id, { actions, idempotencyKey });
        yield {
          type: "block",
          block: {
            type: "confirm",
            id,
            title: "Ready for your confirmation",
            sensitive: true,
            summary: actions.map((action) => ["Proposed action", String(action?.summary || action?.type || "Review the requested change")]),
            actions,
            idempotencyKey,
          },
        };
      }
    },
    async confirm(blockId, approve) {
      let proposal = pending.get(blockId);
      if (!proposal) {
        const chats = await backend.listChats();
        for (const chat of chats) {
          const block = chat.messages?.flatMap((message) => message.blocks || []).find((item) => item?.type === "confirm" && item.id === blockId);
          if (block?.actions?.length) { proposal = { actions: block.actions, idempotencyKey: block.idempotencyKey }; break; }
        }
      }
      if (!proposal) return { ok: false, text: "This confirmation has expired. Please send the request again." };
      if (!approve) {
        pending.delete(blockId);
        return { ok: true, text: "Cancelled. No changes were made." };
      }
      if (!proposal.idempotencyKey) return { ok: false, text: "The server did not provide a confirmation key. Nothing was changed." };
      const result = await backend.confirm(proposal.actions, proposal.idempotencyKey);
      const normalized = normalizeNovaConfirmationResult(result);
      if (normalized.ok) pending.delete(blockId);
      return normalized;
    },
  };
}
