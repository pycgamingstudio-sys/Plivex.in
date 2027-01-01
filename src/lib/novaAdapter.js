import { supabase } from "@/api/backendClient";
import { streamAssistantChat } from "@/lib/assistant-streaming.mjs";

const nowIso = () => new Date().toISOString();
const asError = (error, fallback) => {
  if (!error) return null;
  return new Error(error.message || fallback);
};
const toChat = (row, messages = []) => ({
  id: row.id,
  title: row.title || "New chat",
  updatedAt: new Date(row.last_message_at || row.updated_at || row.created_at).getTime(),
  projectId: row.project_id || undefined,
  messages: messages.map((message) => ({
    id: message.id,
    role: message.role === "assistant" ? "nova" : message.role,
    text: message.content || "",
    blocks: Array.isArray(message.blocks) ? message.blocks.filter((block) => block?.type !== "pending_actions") : [],
    pendingActions: (message.blocks || []).find((block) => block?.type === "pending_actions")?.actions,
    idempotencyKey: (message.blocks || []).find((block) => block?.type === "pending_actions")?.idempotencyKey,
    attachments: Array.isArray(message.attachments) ? message.attachments : [],
    files: Array.isArray(message.attachments) ? message.attachments.map((item) => item.name).filter(Boolean) : [],
    status: message.status,
  })),
});

export function createNovaAdapter({ workspaceId, userId, countryCode }) {
  const requireScope = () => {
    if (!workspaceId || !userId) throw new Error("Your signed-in Main Workspace could not be verified. Please sign in again.");
  };

  async function listChats() {
    requireScope();
    const { data: rows, error } = await supabase.from("nova_conversations")
      .select("id,title,project_id,last_message_at,updated_at,created_at")
      .eq("workspace_id", workspaceId).eq("user_id", userId)
      .is("archived_at", null).order("last_message_at", { ascending: false }).limit(100);
    if (error) throw asError(error, "Could not load Nova chat history.");
    if (!rows?.length) return [];
    const ids = rows.map((row) => row.id);
    const { data: messages, error: messageError } = await supabase.from("nova_messages")
      .select("id,conversation_id,role,content,blocks,attachments,status,created_at")
      .eq("workspace_id", workspaceId).eq("user_id", userId)
      .in("conversation_id", ids).order("created_at", { ascending: true });
    if (messageError) throw asError(messageError, "Could not load Nova messages.");
    const grouped = new Map();
    for (const message of messages || []) {
      const list = grouped.get(message.conversation_id) || [];
      list.push(message);
      grouped.set(message.conversation_id, list);
    }
    return rows.map((row) => toChat(row, grouped.get(row.id) || []));
  }

  async function getChat(id) {
    requireScope();
    const { data: row, error } = await supabase.from("nova_conversations")
      .select("id,title,project_id,last_message_at,updated_at,created_at")
      .eq("workspace_id", workspaceId).eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw asError(error, "Could not open this Nova conversation.");
    if (!row) return null;
    const { data: messages, error: messageError } = await supabase.from("nova_messages")
      .select("id,conversation_id,role,content,blocks,attachments,status,created_at")
      .eq("workspace_id", workspaceId).eq("user_id", userId).eq("conversation_id", id)
      .order("created_at", { ascending: true });
    if (messageError) throw asError(messageError, "Could not load this Nova conversation.");
    return toChat(row, messages || []);
  }

  async function saveChat(chat) {
    requireScope();
    const timestamp = new Date(chat.updatedAt || Date.now()).toISOString();
    const { error } = await supabase.from("nova_conversations").upsert({
      id: chat.id, workspace_id: workspaceId, user_id: userId,
      project_id: chat.projectId || null, title: String(chat.title || "New chat").slice(0, 200),
      last_message_at: timestamp, updated_at: timestamp,
    }, { onConflict: "id" });
    if (error) throw asError(error, "Could not save this Nova conversation.");
    const messages = (chat.messages || []).map((message) => ({
      id: message.id, workspace_id: workspaceId, conversation_id: chat.id, user_id: userId,
      role: message.role === "nova" ? "assistant" : message.role,
      content: String(message.text || ""), blocks: [
        ...(Array.isArray(message.blocks) ? message.blocks.filter((block) => block?.type !== "pending_actions") : []),
        ...(message.pendingActions?.length ? [{ type: "pending_actions", actions: message.pendingActions, idempotencyKey: message.idempotencyKey || null }] : []),
      ],
      attachments: Array.isArray(message.attachments) ? message.attachments : (message.files || []).map((name) => ({ name })),
      status: message.error ? "failed" : message.pending ? "pending" : "complete",
      updated_at: timestamp,
    }));
    if (messages.length) {
      const { error: messageError } = await supabase.from("nova_messages").upsert(messages, { onConflict: "id" });
      if (messageError) throw asError(messageError, "Could not save Nova messages.");
    }
  }

  async function listProjects() {
    requireScope();
    const { data, error } = await supabase.from("nova_projects")
      .select("id,name,description,is_archived,updated_at")
      .eq("workspace_id", workspaceId).eq("is_archived", false)
      .order("updated_at", { ascending: false }).limit(100);
    if (error) throw asError(error, "Could not load Nova projects.");
    return (data || []).map((item) => ({ id: item.id, name: item.name, description: item.description || "" }));
  }

  async function saveProject(project) {
    requireScope();
    const { error } = await supabase.from("nova_projects").upsert({
      id: project.id, workspace_id: workspaceId, created_by: userId,
      name: String(project.name || "").trim().slice(0, 120), description: project.description || null,
      updated_at: nowIso(),
    }, { onConflict: "id" });
    if (error) throw asError(error, "Could not save this Nova project.");
  }

  async function listMemory() {
    requireScope();
    const { data, error } = await supabase.from("nova_memories")
      .select("id,content,scope,project_id,memory_type,updated_at,created_by")
      .eq("workspace_id", workspaceId).order("updated_at", { ascending: false }).limit(200);
    if (error) throw asError(error, "Could not load Nova memory.");
    return (data || []).map((item) => ({ id: item.id, text: item.content, revision:item.updated_at, editable:item.created_by===userId, scope: item.scope, projectId: item.project_id || undefined }));
  }

  async function saveMemory(memory) {
    requireScope();
    const content=String(memory.text || "").trim();
    if(!content || Array.from(content).length>4000)throw new Error("Enter 1 to 4,000 characters.");
    if(memory.revision){
      const {data,error}=await supabase.from("nova_memories")
        .update({content,updated_at:nowIso()}).eq("workspace_id",workspaceId)
        .eq("id",memory.id).eq("created_by",userId).eq("updated_at",memory.revision)
        .select("id").maybeSingle();
      if(error)throw asError(error,"Could not update memory.");
      if(!data)throw new Error("This memory changed or access expired. Refresh and check the latest version.");
      return;
    }
    const { error } = await supabase.from("nova_memories").insert({
      id: memory.id, workspace_id: workspaceId, created_by: userId,
      scope: memory.scope || "personal", project_id: memory.projectId || null,
      memory_type: memory.type || "business_context", content: String(memory.text || "").trim(),
      updated_at: nowIso(),
    });
    if (error) throw asError(error, "Could not save Nova memory.");
  }

  async function deleteMemory(id,revision) {
    requireScope();
    let operation=supabase.from("nova_memories").delete().eq("id",id).eq("workspace_id",workspaceId);
    if(revision)operation=operation.eq("updated_at",revision);
    const {data,error}=await operation.select("id").maybeSingle();
    if(!error&&!data)throw new Error("Memory changed or access expired. Refresh and check again.");
    if (error) throw asError(error, "Could not delete this memory.");
  }

  async function listSchedules() {
    requireScope();
    const { data: tasks, error } = await supabase.from("nova_scheduled_tasks")
      .select("id,prompt,schedule_kind,timezone,enabled,approval_required,next_run_at,last_run_at,last_status,metadata,project_id,created_at")
      .eq("workspace_id", workspaceId).eq("created_by", userId)
      .order("created_at", { ascending: false }).limit(100);
    if (error) throw asError(error, "Could not load Nova scheduled tasks.");
    if (!tasks?.length) return [];
    const ids = tasks.map((task) => task.id);
    const { data: runs, error: runError } = await supabase.from("nova_task_runs")
      .select("id,task_id,status,result,error_code,started_at,completed_at,created_at")
      .eq("workspace_id", workspaceId).eq("created_by", userId)
      .in("task_id", ids).order("created_at", { ascending: false }).limit(200);
    if (runError) throw asError(runError, "Could not load scheduled task history.");
    const grouped = new Map();
    for (const run of runs || []) {
      const list = grouped.get(run.task_id) || [];
      if (list.length < 5) list.push(run);
      grouped.set(run.task_id, list);
    }
    return tasks.map((task) => ({ ...task, runs: grouped.get(task.id) || [] }));
  }

  async function saveSchedule(task) {
    requireScope();
    const { error } = await supabase.from("nova_scheduled_tasks").upsert({
      id: task.id, workspace_id: workspaceId, created_by: userId,
      project_id: task.project_id || task.projectId || null,
      prompt: String(task.prompt || "").trim().slice(0, 2000),
      schedule_kind: task.schedule_kind || "daily",
      cron_expression: task.cron_expression || null,
      run_at: task.run_at || null,
      timezone: task.timezone || "UTC",
      enabled: task.enabled !== false,
      approval_required: task.approval_required !== false,
      next_run_at: task.next_run_at || null,
      last_run_at: task.last_run_at || null,
      last_status: task.last_status || "scheduled",
      metadata: task.metadata || {},
      updated_at: nowIso(),
    }, { onConflict: "id" });
    if (error) throw asError(error, "Could not save this scheduled task.");
  }

  async function deleteSchedule(id) {
    requireScope();
    const { error } = await supabase.from("nova_scheduled_tasks").delete().eq("id", id).eq("workspace_id", workspaceId);
    if (error) throw asError(error, "Could not delete this scheduled task.");
  }

  async function uploadAttachment(file, conversationId) {
    requireScope();
    if (!file || !conversationId) throw new Error("A valid conversation and attachment are required.");
    const rawMimeType = String(file.type || "").split(";")[0].trim().toLowerCase();
    const mimeType = rawMimeType === "audio/m4a" || rawMimeType === "audio/x-m4a" ? "audio/mp4" : rawMimeType === "audio/x-wav" ? "audio/wav" : rawMimeType === "audio/mp3" ? "audio/mpeg" : rawMimeType;
    if (!/^(image\/(jpeg|png|webp)|application\/pdf|audio\/(mpeg|mp3|wav|x-wav|mp4|m4a|ogg|webm|flac|aac))$/i.test(mimeType) || file.size > 8 * 1024 * 1024) {
      throw new Error("Nova accepts JPG, PNG, WebP, PDF and supported audio files up to 8 MB.");
    }
    const safeName = String(file.name || "attachment").normalize("NFKC").replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 90) || "attachment";
    const path = workspaceId + "/" + userId + "/" + conversationId + "/" + crypto.randomUUID() + "-" + safeName;
    const { error } = await supabase.storage.from("nova-attachments").upload(path, file, {
      upsert: false, contentType: mimeType, cacheControl: "3600",
    });
    if (error) throw asError(error, "Could not securely save this attachment.");
    return { bucket: "nova-attachments", path, name: safeName, type: file.type, size: file.size };
  }

  async function searchMessages(query, limit = 30) {
    requireScope();
    const { data, error } = await supabase.rpc("nova_search_messages", { p_query: query, p_limit: limit });
    if (error) throw asError(error, "Nova message search is unavailable.");
    return Array.isArray(data) ? data : [];
  }

  async function ask(messages, files = [], signal, onPartial, projectId = null) {
    requireScope();
    if (String(messages.at(-1)?.text ?? "").length > 1200)
      throw new Error("Please shorten this message to 1,200 characters. Nothing was sent.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const accessToken = sessionData?.session?.access_token;
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!accessToken || !supabaseUrl || !anonKey) throw new Error("Your Plivex session is unavailable. Please sign in again.");
    let image = null;
    let audio = null;
    const file = files?.[0];
    if (file) {
      const rawFileMimeType = String(file.type || "").split(";")[0].trim().toLowerCase();
      const fileMimeType = rawFileMimeType === "audio/m4a" || rawFileMimeType === "audio/x-m4a" ? "audio/mp4" : rawFileMimeType === "audio/x-wav" ? "audio/wav" : rawFileMimeType === "audio/mp3" ? "audio/mpeg" : rawFileMimeType;
      const audioFile = /^audio\/(mpeg|mp3|wav|x-wav|mp4|m4a|ogg|webm|flac|aac)$/i.test(fileMimeType);
      if (!audioFile && !/^(image\/(jpeg|png|webp)|application\/pdf)$/i.test(fileMimeType)) {
        throw new Error("Nova accepts JPG, PNG, WebP, PDF and supported audio attachments.");
      }
      if (audioFile && file.size > 4 * 1024 * 1024) throw new Error("Audio files must be smaller than 4 MB.");
      if (!audioFile && file.size > 8 * 1024 * 1024) throw new Error("Please attach a file smaller than 8 MB.");
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read the selected attachment."));
        reader.readAsDataURL(file);
      });
      const attachment = { mimeType: fileMimeType, data: dataUrl.split(",")[1] || "" };
      if (audioFile) audio = attachment;
      else image = attachment;
    }
    const result = await streamAssistantChat({
      url: supabaseUrl.replace(/\/+$/, "") + "/functions/v1/assistant-chat",
      anonKey, accessToken, signal,
      body: {
        workspaceId,
        countryCode: countryCode || null,
        messages: messages.slice(-16).map((message) => ({
          role: message.role === "nova" || message.role === "assistant" ? "assistant" : "user",
          content: String(message.text || "").slice(0, 1200),
        })),
        image,
        audio,
        projectId: projectId || null,
      },
      onPartial,
    });
    return result;
  }

  async function workflowRequest(action, payload = {}) {
    requireScope();
    const { data, error } = await supabase.functions.invoke("workspace-platform", { body: { action, ...payload } });
    if (error) throw asError(error, "Nova specialist workflow is unavailable.");
    if (!data?.ok) throw new Error(data?.error || "Nova specialist workflow failed.");
    return data;
  }
  const listAgentWorkflows = async () => (await workflowRequest("nova.workflow.list")).workflows || [];
  const createAgentWorkflow = async (workflow) => workflowRequest("nova.workflow.create", workflow);
  const getAgentWorkflow = async (workflowId) => workflowRequest("nova.workflow.get", { workflowId });
  const runAgentWorkflow = async (workflowId, expectedVersion) => workflowRequest("nova.workflow.run", { workflowId, expectedVersion });
  const cancelAgentWorkflow = async (workflowId, expectedVersion) => workflowRequest("nova.workflow.cancel", { workflowId, expectedVersion });
  const approveAgentWorkflow = async (workflowId, expectedVersion, approved) => workflowRequest("nova.workflow.approval", { workflowId, expectedVersion, approved });

  async function submitFeedback({ conversationId, messageId, feedback, reasonCode }) {
    requireScope();
    const { data, error } = await supabase.functions.invoke("workspace-platform", {
      body: { action: "nova.feedback.submit", conversationId, messageId, feedback, reasonCode },
    });
    if (error) throw asError(error, "Could not save Nova response feedback.");
    if (!data?.ok) throw new Error(data?.error || "Could not save Nova response feedback.");
    return data.feedback;
  }

  async function confirm(actions, idempotencyKey) {
    requireScope();
    const { data, error } = await supabase.functions.invoke("assistant-confirm", {
      body: { actions, idempotencyKey },
    });
    if (error) throw asError(error, "Nova could not complete the approved action.");
    return data || { ok: false, error: "No confirmation result was returned." };
  }

  return { listChats, getChat, saveChat, listProjects, saveProject, listMemory, saveMemory, deleteMemory, listSchedules, saveSchedule, deleteSchedule, uploadAttachment, searchMessages, ask, confirm, submitFeedback, listAgentWorkflows, createAgentWorkflow, getAgentWorkflow, runAgentWorkflow, cancelAgentWorkflow, approveAgentWorkflow };
}
