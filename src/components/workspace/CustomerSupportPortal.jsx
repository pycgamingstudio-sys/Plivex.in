import { useEffect, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";
import { Button } from "@/components/ui/button";

const entry = "block w-full rounded-lg border border-slate-300 p-2 text-sm";

export default function CustomerSupportPortal({ portalWorkspace, clientId }) {
  const [items, setItems] = useState([]);
  const [thread, setThread] = useState([]);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const keys = useRef(new Map());

  useEffect(() => {
    let active = true;
    setLoading(true);
    supabase.rpc("main_workspace_support_portal", {
      p_portal_workspace: portalWorkspace, p_client: clientId, p_action: "list", p_values: {}, p_key: null,
    }).then(({ data, error: problem }) => {
      if (!active) return;
      if (problem || !data?.ok) setError(data?.reason || "Could not load support tickets.");
      setItems(data?.tickets || []);
      setLoading(false);
    });
    return () => { active = false; };
  }, [portalWorkspace, clientId, revision]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    setThreadLoading(true);
    supabase.rpc("main_workspace_support_portal", {
      p_portal_workspace: portalWorkspace, p_client: clientId, p_action: "thread", p_values: { ticket_id: selected }, p_key: null,
    }).then(({ data, error: problem }) => {
      if (!active) return;
      if (problem || !data?.ok) setError(data?.reason || "The conversation is unavailable.");
      setThread(data?.messages || []);
      setThreadLoading(false);
    });
    return () => { active = false; };
  }, [portalWorkspace, clientId, selected, revision]);

  const submit = (action, extra = {}) => async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = { ...Object.fromEntries(new FormData(form)), ...extra };
    const key = JSON.stringify([portalWorkspace, clientId, action, values]);
    if (!keys.current.has(key)) keys.current.set(key, crypto.randomUUID());
    setBusy(true);
    setError("");
    try {
      const { data, error: problem } = await supabase.rpc("main_workspace_support_portal", {
        p_portal_workspace: portalWorkspace, p_client: clientId, p_action: action, p_values: values, p_key: keys.current.get(key),
      });
      if (problem || !data?.ok) throw new Error(data?.reason || "Could not send your message. Try again.");
      keys.current.delete(key);
      form.reset();
      if (action === "create") setSelected(data.id);
      refresh(value => value + 1);
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  };

  return <section className="space-y-3 rounded-2xl border bg-white p-5">
    <h3 className="font-semibold">Customer support</h3>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <form onSubmit={submit("create")} className="space-y-2">
      <label>Ticket subject<input name="subject" required maxLength={160} className={entry} /></label>
      <label>How can we help?<textarea name="body" required maxLength={6000} className={entry} /></label>
      <Button disabled={busy}>Submit ticket</Button>
    </form>
    {loading ? <p role="status">Loading tickets…</p> : !items.length ? <p>No support tickets yet.</p> :
      <ul>{items.map(item => <li key={item.id} className="border-t py-2 text-sm">
        <button type="button" className="font-semibold text-violet-700" onClick={() => { setThread([]); setSelected(item.id); }}>{item.subject}</button>
        <span className="ml-2">{({open:"Open",waiting:"Waiting on Customer",resolved:"Resolved"})[item.status]||item.status}</span>
      </li>)}</ul>}
    {selected && <div className="space-y-2" aria-label="Customer support conversation">
      {threadLoading ? <p role="status">Loading messages…</p> : thread.map(message => <article key={message.id} className="border-t py-2 text-sm">
        <strong>{message.sender_type === "customer" ? "Customer" : "Support"}</strong>
        <p className="whitespace-pre-wrap break-words">{message.body}</p>
      </article>)}
      {items.find(item => item.id === selected)?.status !== "resolved" && <form onSubmit={submit("reply", { ticket_id: selected })} className="space-y-2">
        <label>Your reply<textarea name="body" required maxLength={6000} className={entry} /></label>
        <Button disabled={busy}>Send reply</Button>
      </form>}
    </div>}
  </section>;
}
