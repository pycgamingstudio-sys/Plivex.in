import { createNovaAdapter } from "@/lib/novaAdapter";
import { classifyNovaScheduledPrompt, nextNovaRunAt } from "../../shared/nova-schedule-utils.mjs";

export function createPlivexNovaUiAdapter({ workspaceId, userId }) {
  const backend = createNovaAdapter({ workspaceId, userId });
  const pending = new Map();

  return {
    isDemo: false,
    async overview() {
      // The supplied UI supports overview blocks; the existing Plivex adapter does not
      // expose a separate overview query, so don't fabricate business figures.
      return [];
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
        when: task.schedule_kind === "weekly" ? "Every Monday, 9:00 AM"
          : task.schedule_kind === "monthly" ? "1st of every month, 9:00 AM"
          : "Every day, 9:00 AM",
        enabled: Boolean(task.enabled),
        schedule_kind: task.schedule_kind,
        timezone: task.timezone,
        metadata: task.metadata || {},
        next_run_at: task.next_run_at || null,
        approval_required: task.approval_required,
        last_status: task.last_status,
      }));
    },
    async saveSchedule(schedule) {
      if (!classifyNovaScheduledPrompt(schedule.prompt)) {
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
        approval_required: false,
        last_status: schedule.enabled ? "scheduled" : "paused",
      });
    },
    deleteSchedule: backend.deleteSchedule,
    async *stream(chatId, messages, files, signal, projectId) {
      if (!chatId) throw new Error("A Nova conversation is required.");
      if (files.length > 1) {
        throw new Error("Please attach one image or PDF at a time.");
      }
      const result = await backend.ask(messages, files, signal, () => {}, projectId || null);
      if (signal.aborted) throw new DOMException("Request stopped", "AbortError");
      if (result?.reply) yield { type: "text", delta: String(result.reply) };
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
      pending.delete(blockId);
      if (!approve) return { ok: true, text: "Cancelled. No changes were made." };
      if (!proposal.idempotencyKey) return { ok: false, text: "The server did not provide a confirmation key. Nothing was changed." };
      const result = await backend.confirm(proposal.actions, proposal.idempotencyKey);
      return {
        ok: Boolean(result?.ok),
        text: result?.message || result?.text || result?.error || "Plivex did not return a verified result.",
      };
    },
  };
}
