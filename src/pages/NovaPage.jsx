import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowUp, Bot, BriefcaseBusiness, CalendarClock, Check, CheckCircle2, ChevronDown, FileText, FolderPlus, MessageSquare, Plus, Search, Send, Sparkles, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { createNovaAdapter } from "@/lib/novaAdapter";

const uid = () => crypto.randomUUID();
const suggestions = ["Aaj ki sales ka summary do", "Pending invoices kitne hain?", "Is mahine ke expenses samjhao", "Low-stock products dikhao"];
const formatTime = (value) => value ? new Date(value).toLocaleString() : "";

export default function NovaPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const adapter = useMemo(() => createNovaAdapter({ workspaceId: user?.workspace_id, userId: user?.id }), [user?.workspace_id, user?.id]);
  const [chats, setChats] = useState([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [memories, setMemories] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [view, setView] = useState("chats");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [projectDraft, setProjectDraft] = useState("");
  const [scheduleDraft, setScheduleDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const abortRef = useRef(null);
  const endRef = useRef(null);
  const fileRef = useRef(null);

  const refreshChats = useCallback(async () => {
    const items = await adapter.listChats();
    setChats(items);
    return items;
  }, [adapter]);

  const refreshSideData = useCallback(async () => {
    const [p, m] = await Promise.all([adapter.listProjects(), adapter.listMemory()]);
    setProjects(p); setMemories(m);
  }, [adapter]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([adapter.listChats(), adapter.listProjects(), adapter.listMemory()])
      .then(([c, p, m]) => {
        if (!alive) return;
        setChats(c); setProjects(p); setMemories(m);
        if (c.length) { setActiveId(c[0].id); setMessages(c[0].messages || []); }
      })
      .catch((e) => alive && setError(e.message || "Nova could not load your workspace data."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; abortRef.current?.abort(); };
  }, [adapter]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  useEffect(() => {
    if (!query.trim()) { setSearchResults([]); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      adapter.searchMessages(query.trim()).then((rows) => active && setSearchResults(rows))
        .catch((e) => active && setError(e.message || "Search failed."));
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [adapter, query]);

  const activeChat = chats.find((item) => item.id === activeId) || null;

  async function createChat() {
    setError("");
    const chat = { id: uid(), title: "New chat", updatedAt: Date.now(), projectId: projectId || undefined, messages: [] };
    try {
      await adapter.saveChat(chat);
      setChats((current) => [chat, ...current]);
      setActiveId(chat.id); setMessages([]); setView("chats"); setDraft(""); setQuery("");
    } catch (e) { setError(e.message || "Could not create a new chat."); }
  }

  async function openChat(id, targetMessageId) {
    const selected = chats.find((item) => item.id === id);
    if (!selected) {
      const all = await refreshChats();
      const found = all.find((item) => item.id === id);
      if (!found) return;
      setActiveId(found.id); setMessages(found.messages || []);
    } else {
      setActiveId(selected.id); setMessages(selected.messages || []);
    }
    setView("chats");
    if (targetMessageId) window.setTimeout(() => document.getElementById("nova-message-" + targetMessageId)?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
  }

  async function persist(nextMessages, titleOverride) {
    if (!activeId) return;
    const chat = {
      id: activeId, title: titleOverride || activeChat?.title || nextMessages.find((m) => m.role === "user")?.text?.slice(0, 42) || "New chat",
      updatedAt: Date.now(), projectId: activeChat?.projectId || projectId || undefined, messages: nextMessages,
    };
    await adapter.saveChat(chat);
    setChats((current) => [chat, ...current.filter((item) => item.id !== chat.id)]);
  }

  async function send(raw = draft) {
    const text = String(raw || "").trim();
    if ((!text && !attachment) || busy) return;
    let chatId = activeId;
    if (!chatId) {
      const chat = { id: uid(), title: text.slice(0, 42) || attachment?.name || "New chat", updatedAt: Date.now(), projectId: projectId || undefined, messages: [] };
      await adapter.saveChat(chat);
      setChats((current) => [chat, ...current]); setActiveId(chat.id); chatId = chat.id;
    }
    const userMessage = { id: uid(), role: "user", text, files: attachment ? [attachment.name] : [], attachments: attachment ? [{ name: attachment.name, type: attachment.type, size: attachment.size }] : [] };
    const next = [...messages, userMessage];
    setMessages(next); setDraft(""); setError("");
    const sentFile = attachment; setAttachment(null);
    setBusy(true);
    try {
      const currentChat = chats.find((item) => item.id === chatId);
      const title = currentChat?.title && currentChat.title !== "New chat" ? currentChat.title : (text || sentFile?.name || "New chat").slice(0, 42);
      const baseChat = { id: chatId, title, updatedAt: Date.now(), projectId: currentChat?.projectId || projectId || undefined, messages: next };
      await adapter.saveChat(baseChat);
      setChats((current) => [baseChat, ...current.filter((item) => item.id !== chatId)]);
      const controller = new AbortController(); abortRef.current = controller;
      const assistantId = uid();
      setMessages((current) => [...current, { id: assistantId, role: "nova", text: "", pending: true }]);
      const result = await adapter.ask(next, sentFile ? [sentFile] : [], controller.signal, (partial) => {
        setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, text: partial } : item));
      });
      const actions = result.pendingActions || (result.pendingAction ? [result.pendingAction] : []);
      const assistantMessage = {
        id: assistantId, role: "nova", text: result.reply || "",
        pending: false,
        pendingActions: actions.length ? actions : undefined,
        idempotencyKey: result.idempotencyKey || result.pendingAction?.idempotencyKey || null,
      };
      const completed = [...next, assistantMessage];
      setMessages(completed);
      const finalChat = { ...baseChat, messages: completed, updatedAt: Date.now() };
      await adapter.saveChat(finalChat);
      setChats((current) => [finalChat, ...current.filter((item) => item.id !== chatId)]);
    } catch (e) {
      const failed = [...next, { id: uid(), role: "nova", text: "", error: e.message || "Nova could not complete the request." }];
      setMessages(failed);
      try { await adapter.saveChat({ id: chatId, title: text.slice(0, 42) || "New chat", updatedAt: Date.now(), projectId: projectId || undefined, messages: failed }); } catch { /* keep the original error visible */ }
      setError(e.message || "Nova could not complete the request.");
    } finally { setBusy(false); abortRef.current = null; }
  }

  async function confirmActions(message) {
    if (!message?.pendingActions?.length || !message.idempotencyKey || busy) return;
    setBusy(true); setError("");
    try {
      const result = await adapter.confirm(message.pendingActions, message.idempotencyKey);
      const text = result?.ok ? (result.message || result.text || "Action completed. Please verify the updated record in Plivex.") : (result?.error || "The action could not be verified.");
      const updated = messages.map((item) => item.id === message.id ? { ...item, pendingActions: undefined, actionStatus: result?.ok ? "done" : "unverified" } : item);
      const withStatus = [...updated, { id: uid(), role: "nova", text, actionStatus: result?.ok ? "done" : "unverified" }];
      setMessages(withStatus); await persist(withStatus);
    } catch (e) { setError(e.message || "Could not confirm the action."); }
    finally { setBusy(false); }
  }

  async function createProject() {
    const name = projectDraft.trim(); if (!name) return;
    const project = { id: uid(), name };
    try { await adapter.saveProject(project); setProjects((current) => [project, ...current]); setProjectDraft(""); }
    catch (e) { setError(e.message || "Could not create project."); }
  }

  async function addMemory() {
    const text = memoryDraft.trim(); if (!text) return;
    const memory = { id: uid(), text };
    try { await adapter.saveMemory(memory); setMemories((current) => [memory, ...current]); setMemoryDraft(""); }
    catch (e) { setError(e.message || "Could not save memory."); }
  }

  async function deleteMemory(id) {
    try { await adapter.deleteMemory(id); setMemories((current) => current.filter((item) => item.id !== id)); }
    catch (e) { setError(e.message || "Could not delete memory."); }
  }

  async function createSchedule() {
    setError("Scheduled tasks are not activated yet. The database foundation is in place; the secure Cron runner is the next implementation step.");
  }

  function goInvoiceDesk() { navigate("/workspace/dashboard", { replace: false }); }
  function goBack() { if (window.history.length > 1) navigate(-1); else navigate("/workspace/dashboard"); }

  return (
    <div className="min-h-[calc(100dvh-100px)] overflow-hidden rounded-2xl border border-violet-100 bg-[#F7F5FC] text-slate-900 shadow-sm">
      <header className="flex flex-wrap items-center gap-2 border-b border-violet-100 bg-white px-3 py-3 sm:px-5">
        <button onClick={goBack} className="rounded-xl p-2 text-slate-600 hover:bg-slate-100" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <div className="flex min-w-0 flex-1 items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-100 text-violet-700"><Sparkles className="h-5 w-5" /></span><div><h1 className="text-sm font-bold">Plivex Nova</h1><p className="text-[11px] text-slate-500">AI Business Manager · {user?.workspace_name || "Main Workspace"}</p></div></div>
        <button onClick={() => setOverviewOpen((v) => !v)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Overview</button>
        <button onClick={goInvoiceDesk} className="rounded-xl bg-violet-700 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-800">Invoice Desk</button>
      </header>
      <div className="grid min-h-[680px] grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="border-b border-violet-100 bg-white p-3 lg:border-b-0 lg:border-r">
          <button onClick={createChat} className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-700 px-3 py-2.5 text-sm font-semibold text-white"><Plus className="h-4 w-4" /> New chat</button>
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 text-[11px]">
            {[["chats","Chats"],["memory","Memory"],["projects","Projects"],["scheduled","Scheduled"]].map(([key,label]) => <button key={key} onClick={() => setView(key)} className={view===key?"rounded-lg bg-white px-1 py-2 font-semibold text-violet-700 shadow-sm":"rounded-lg px-1 py-2 text-slate-500"}>{label}</button>)}
          </div>
          <div className="mt-3">
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2"><Search className="h-4 w-4 text-slate-400" /><input className="min-w-0 flex-1 text-xs outline-none" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search messages" /></label>
            {query.trim() && <div className="mt-2 max-h-40 overflow-auto rounded-xl border border-slate-100 bg-white">{searchResults.map((result) => <button key={result.message_id} onClick={() => openChat(result.conversation_id, result.message_id)} className="block w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-violet-50"><b className="block truncate text-[11px]">{result.title}</b><span className="line-clamp-2 text-[10px] text-slate-500">{result.snippet}</span></button>)}{!searchResults.length&&<p className="p-3 text-xs text-slate-400">No matching messages.</p>}</div>}
          </div>
          {view==="chats" && <div className="mt-3 max-h-[45vh] space-y-1 overflow-auto">{chats.filter((item)=>!projectId||item.projectId===projectId).map((chat)=> <button key={chat.id} onClick={()=>openChat(chat.id)} className={activeId===chat.id?"flex w-full items-center gap-2 rounded-xl bg-violet-50 px-3 py-2 text-left text-xs font-semibold text-violet-800":"flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-slate-600 hover:bg-slate-50"}><MessageSquare className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate">{chat.title}</span></button>)}</div>}
          {view==="projects" && <div className="mt-3 space-y-2"><input value={projectDraft} onChange={(e)=>setProjectDraft(e.target.value)} placeholder="Project name" className="w-full rounded-xl border px-3 py-2 text-xs"/><button onClick={createProject} className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"><FolderPlus className="mr-1 inline h-4 w-4"/>Create project</button><select value={projectId} onChange={(e)=>setProjectId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-xs"><option value="">All projects</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>{projects.map(p=><p key={p.id} className="truncate rounded-lg bg-slate-50 p-2 text-xs">{p.name}</p>)}</div>}
          {view==="memory" && <div className="mt-3 space-y-2"><textarea value={memoryDraft} onChange={(e)=>setMemoryDraft(e.target.value)} placeholder="Business memory to remember..." className="w-full rounded-xl border p-2 text-xs"/><button onClick={addMemory} className="w-full rounded-xl bg-violet-700 px-3 py-2 text-xs font-semibold text-white">Save memory</button>{memories.map(m=><div key={m.id} className="rounded-xl border border-slate-100 p-2 text-xs"><p>{m.text}</p><button onClick={()=>deleteMemory(m.id)} className="mt-1 text-red-600">Delete</button></div>)}</div>}
          {view==="scheduled" && <div className="mt-3 space-y-2"><textarea value={scheduleDraft} onChange={(e)=>setScheduleDraft(e.target.value)} placeholder="e.g. Send me yesterday's sales summary every morning" className="w-full rounded-xl border p-2 text-xs"/><button onClick={createSchedule} className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"><CalendarClock className="mr-1 inline h-4 w-4"/>Add scheduled task</button><p className="text-[11px] text-amber-700">Cron execution is not active yet. No task will run until the secure scheduler is deployed.</p></div>}
        </aside>
        <main className="flex min-h-[680px] min-w-0 flex-col bg-[#FAF9FD]">
          {view!=="chats" ? <div className="m-4 rounded-2xl border border-violet-100 bg-white p-5"><h2 className="font-bold">{view==="memory"?"Permanent business memory":view==="projects"?"Projects":"Scheduled tasks"}</h2><p className="mt-2 text-sm text-slate-500">Manage Nova's workspace context from the left panel. Data is stored in Supabase and protected by workspace membership policies.</p></div> :
            <>
              <div className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-2"><span className="text-xs font-semibold text-slate-500">{activeChat?.title || "New conversation"}</span><span className="text-[10px] text-slate-400">{activeChat?formatTime(activeChat.updatedAt):""}</span></div>
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {!messages.length ? <div className="mx-auto mt-16 max-w-xl text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-violet-100 text-violet-700"><Bot className="h-7 w-7"/></span><h2 className="mt-4 text-xl font-bold">What should we look at today?</h2><p className="mt-2 text-sm text-slate-500">Ask about sales, invoices, customers, expenses, inventory or business performance in Hindi, Hinglish or English.</p><div className="mt-5 flex flex-wrap justify-center gap-2">{suggestions.map((item)=><button key={item} onClick={()=>send(item)} className="rounded-full border border-violet-100 bg-white px-3 py-2 text-xs text-violet-800 hover:bg-violet-50">{item}</button>)}</div></div> :
                  messages.map((message)=><article id={"nova-message-"+message.id} key={message.id} className={message.role==="user"?"ml-auto max-w-[88%] rounded-2xl rounded-br-sm bg-violet-700 p-3 text-sm text-white":"mr-auto max-w-[92%] rounded-2xl rounded-bl-sm border border-slate-100 bg-white p-4 text-sm text-slate-800 shadow-sm"}><p className="whitespace-pre-wrap leading-6">{message.text}</p>{message.files?.map((file)=><span key={file} className="mt-2 inline-block rounded-lg bg-violet-50 px-2 py-1 text-xs text-violet-700">{file}</span>)}{message.pending&&<p className="mt-2 text-xs text-slate-400">Nova is thinking…</p>}{message.error&&<p className="mt-2 text-xs text-red-600">{message.error}</p>}{message.pendingActions?.length>0&&<div className="mt-3 rounded-xl border border-violet-100 bg-violet-50 p-3"><p className="font-semibold text-violet-900">Ready for your confirmation</p>{message.pendingActions.map((action,i)=><p key={i} className="mt-2 text-xs text-slate-700">{action.summary||action.type}</p>)}<button disabled={busy} onClick={()=>confirmActions(message)} className="mt-3 rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white">Confirm & Save</button></div>}{message.actionStatus&&<p className="mt-2 flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5"/> {message.actionStatus==="done"?"Saved; check the updated Plivex record.":"Action status requires verification."}</p>}</article>)
                }
                <div ref={endRef}/>
              </div>
              <form onSubmit={(e)=>{e.preventDefault();send();}} className="border-t border-slate-100 bg-white p-3">
                {attachment&&<div className="mb-2 flex items-center gap-2 text-xs text-slate-600">{attachment.name}<button type="button" onClick={()=>setAttachment(null)} className="text-red-600">Remove</button></div>}
                <div className="flex items-end gap-2"><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e)=>setAttachment(e.target.files?.[0]||null)}/><button type="button" onClick={()=>fileRef.current?.click()} className="rounded-xl border p-3 text-violet-700" aria-label="Attach image or PDF"><FileText className="h-4 w-4"/></button><textarea value={draft} onChange={(e)=>setDraft(e.target.value)} onKeyDown={(e)=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} rows={1} placeholder="Message Nova…" className="min-h-11 min-w-0 flex-1 resize-y rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-violet-400"/><button disabled={busy||(!draft.trim()&&!attachment)} className="rounded-xl bg-violet-700 p-3 text-white disabled:opacity-50" aria-label="Send message"><Send className="h-4 w-4"/></button>{busy&&<button type="button" onClick={()=>abortRef.current?.abort()} className="rounded-xl border p-3 text-slate-600" aria-label="Stop">Stop</button>}</div>
              </form>
            </>
          }
        </main>
      </div>
      {overviewOpen&&<div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/40 p-4" onClick={()=>setOverviewOpen(false)}><section className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e)=>e.stopPropagation()}><div className="flex items-center justify-between"><h2 className="font-bold">Main Workspace</h2><button onClick={()=>setOverviewOpen(false)}><X className="h-4 w-4"/></button></div><p className="mt-3 text-sm text-slate-600">{user?.workspace_name||"Your Plivex workspace"}</p><p className="mt-1 text-xs text-slate-500">Country: {user?.country_code||"Not set"} · Currency: {user?.currency_code||"Not set"}</p><p className="mt-3 text-xs text-slate-500">Nova uses your authenticated workspace context and existing Plivex AI router.</p></section></div>}
      {error&&<div role="alert" className="fixed bottom-24 left-1/2 z-[90] max-w-[90vw] -translate-x-1/2 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700 shadow-lg">{error}<button onClick={()=>setError("")} className="ml-3 font-bold">Dismiss</button></div>}
    </div>
  );
}
