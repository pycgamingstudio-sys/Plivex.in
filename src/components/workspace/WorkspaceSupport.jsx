import PageShell from "@/components/PageShell";
import { ErrorState } from "@/components/ui/workspace";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { RecordTasks } from "./tasks/WorkspaceTasks";

const field = "block w-full rounded-lg border border-slate-300 p-2 text-sm";
const ticketColumns = "id,subject,status,priority,channel,sla_due_at,sla_escalated_at,assignee,customer_id,linked_invoice_id,linked_order_id";
const ticketId = value => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value || "") ? value : "";
const priorityStyle = { urgent:"border-red-200 bg-red-50 text-red-700", high:"border-orange-200 bg-orange-50 text-orange-700", normal:"border-blue-200 bg-blue-50 text-blue-700", low:"border-slate-200 bg-slate-50 text-slate-600" };
const slaLabel = value => {
  const remaining = Date.parse(value) - Date.now();
  if (!Number.isFinite(remaining)) return "SLA unavailable";
  const hours = Math.ceil(Math.abs(remaining) / 3600000);
  return remaining < 0 ? `Overdue by ${hours}h` : `Due in ${hours}h`;
};

export function SupportCard({ home = false, onRetry } = {}) {
  const { user } = useAuth();
  const [counts, setCounts] = useState(null);
  useEffect(() => {
    let current = true;
    if (!user?.workspace_id) return;
    const count = () => supabase.from("workspace_support_tickets").select("id", { head: true, count: "exact" })
      .eq("workspace_id", user.workspace_id).neq("status", "resolved").neq("status", "closed");
    Promise.all([count(), count().lt("sla_due_at", new Date().toISOString())]).then(([open, breach]) => {
      if (current) setCounts({ open: open.count, breach: breach.count, error: open.error || breach.error });
    });
    return () => { current = false; };
  }, [user?.workspace_id]);
  if (counts?.error && home) return null;
  if (counts?.error && onRetry) return <ErrorState message="Could not load this summary." onRetry={onRetry} />;
  return <section className="rounded-2xl border bg-white p-4">
    <h2 className="font-semibold">Support tickets</h2>
    <p className="my-2 text-sm text-slate-600" aria-live="polite">{!counts ? "Checking tickets…" : counts.error ?
      "Ticket counts are unavailable." : `${counts.open || 0} open · ${counts.breach || 0} past SLA`}</p>
    <Link to="/workspace/support" className="text-sm font-semibold text-violet-700 underline">Open support</Link>
  </section>;
}

export default function WorkspaceSupport() {
  const { user } = useAuth();
  const workspaceId = user?.workspace_id;
  const canManage = ["admin", "manager"].includes(user?.role);
  const [params] = useSearchParams();
  const customerId = ticketId(params.get("customer"));
  const requested = ticketId(params.get("ticket"));
  const [select, setSelect] = useState(requested);
  const [tickets, setTickets] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [members, setMembers] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerChoice, setCustomerChoice] = useState(customerId);
  const [context, setContext] = useState({ messages: [], tags: [], invoices: [], orders: [], customer: null });
  const [reply, setReply] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const retryKeys = useRef(new Map());
  const selected = tickets.find(ticket => ticket.id === select);

  useEffect(() => { if (requested) setSelect(requested); }, [requested]);
  useEffect(() => { setCustomerChoice(customerId); }, [customerId]);
  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    setLoading(true);
    let query = supabase.from("workspace_support_tickets").select(ticketColumns).eq("workspace_id", workspaceId);
    if (customerId) query = query.eq("customer_id", customerId);
    if (requested) query = query.eq("id", requested);
    Promise.all([
      query.order("sla_due_at").limit(200),
      supabase.from("workspace_support_canned_replies").select("id,title,body").eq("workspace_id",workspaceId).order("title"),
      canManage ? supabase.from("workspace_members").select("name,user_id").eq("workspace_id",workspaceId).eq("status","active") : Promise.resolve({ data: [] }),
      canManage ? supabase.from("clients").select("id,name,company").eq("workspace_id",workspaceId).order("name").limit(500) : Promise.resolve({ data: [] }),
    ]).then(([items, responses, staff, clientRows]) => {
      if (!active) return;
      if (items.error || responses.error || clientRows.error) setError("Could not load support tickets or customer choices.");
      setTickets(items.data || []);
      setTemplates(responses.data || []);
      setMembers(staff.data || []);
      setCustomers(clientRows.data || []);
      setLoading(false);
    });
    return () => { active = false; };
  }, [workspaceId, customerId, requested, revision, canManage]);

  const selectedId = selected?.id;
  const selectedCustomer = selected?.customer_id;
  const portalTicket = selected?.channel === "portal";
  useEffect(() => {
    if (!workspaceId || !selectedId) return;
    let active = true;
    setDetailLoading(true);
    setDetailError("");
    setContext({ messages: [], tags: [], invoices: [], orders: [], customer: null });
    const filter = table => supabase.from(table).select("*").eq("workspace_id", workspaceId).eq("ticket_id", selectedId);
    Promise.all([
      filter("workspace_support_messages").order("created_at", { ascending: false }).limit(100),
      filter("workspace_support_ticket_tags"),
      selectedCustomer ? supabase.from("invoices").select("id,number,status,issue_date").eq("workspace_id",workspaceId).eq("client_id",selectedCustomer).order("issue_date",{ ascending:false }).limit(10) : Promise.resolve({ data: [] }),
      selectedCustomer ? supabase.from("sales_orders").select("id,order_number,status,order_date").eq("workspace_id",workspaceId).eq("client_id",selectedCustomer).order("order_date",{ ascending:false }).limit(10) : Promise.resolve({ data: [] }),
      selectedCustomer ? supabase.from("clients").select("name,company").eq("workspace_id",workspaceId).eq("id",selectedCustomer).maybeSingle() : Promise.resolve({ data: null }),
      portalTicket ? supabase.rpc("main_workspace_support_customer_history", { p_workspace_id: workspaceId, p_ticket_id: selectedId }) : Promise.resolve({ data: null }),
    ]).then(([messages, tags, invoices, orders, customer, portal]) => {
      if (!active) return;
      if ([messages,tags,invoices,orders,customer,portal].some(item => item.error)) setDetailError("Some ticket or customer details could not be loaded.");
      setContext({ messages: (messages.data || []).reverse(), tags: tags.data || [], invoices: portal.data?.invoices || invoices.data || [],
        orders: portal.data?.orders || orders.data || [], customer: portal.data?.customer || customer.data });
      setDetailLoading(false);
    });
    return () => { active = false; };
  }, [workspaceId, selectedId, selectedCustomer, revision, portalTicket]);

  const command = async (action, values) => {
    setBusy(true);
    setError("");
    const key = JSON.stringify([workspaceId, action, values]);
    if (!retryKeys.current.has(key)) retryKeys.current.set(key, crypto.randomUUID());
    try {
      const { data, error: problem } = await supabase.rpc("main_workspace_support_command", {
        p_workspace_id: workspaceId, p_action: action, p_values: values, p_key: retryKeys.current.get(key),
      });
      if (problem || !data?.ok) throw new Error(data?.reason || "Could not save. Try again.");
      retryKeys.current.delete(key);
      setRevision(value => value + 1);
      return data;
    } catch (problem) { setError(problem.message); return null; }
    finally { setBusy(false); }
  };
  const simpleForm = (action, extra = {}) => async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const result = await command(action, { ...Object.fromEntries(new FormData(form)), ...extra });
    if (result) {
      form.reset();
      if (action === "create_ticket") setSelect(result.id);
    }
  };

  return <PageShell title={customerId ? "Customer tickets" : "Support tickets"} subtitle="Track customer requests, response ownership and service status." group="customers">

    {(customerId || requested) && <Link to="/workspace/support" className="text-sm text-violet-700 underline">All tickets</Link>}
    <details className="rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Intake channels</summary>
      <p className="mt-2 text-xs text-slate-500">Priority order: Urgent → High → Normal → Low. SLA countdowns use each ticket's recorded due time.</p>
      <ul className="list-disc pt-2 pl-5">
        <li>Portal form · verified customers can submit tickets.</li>
        <li>Email · Not connected. Configure the provider and verify inbound delivery before enabling this channel.</li>
        <li>WhatsApp · Not connected. Configure the provider and complete webhook verification before enabling this channel.</li>
      </ul>
      <Link to="/platform" className="text-violet-700 underline">Open integration settings</Link>
    </details>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <form onSubmit={simpleForm("create_ticket")} className="grid gap-3 rounded-xl border bg-white p-3 sm:grid-cols-2">
      <label>Subject<input required name="subject" maxLength={160} className={field} /></label>
      {canManage ? <label className="block">Customer (optional)<CustomerCombobox customers={customers} value={customerChoice} onChange={setCustomerChoice}/></label> : customerId && <input type="hidden" name="customer_id" value={customerId} />}
      <label>Priority<select name="priority" defaultValue="normal" className={field}>
        {["low", "normal", "high", "urgent"].map(priority => <option key={priority}>{priority}</option>)}</select></label>
      <label className="sm:col-span-2">Description / Initial message<textarea name="body" required minLength={3} maxLength={6000} className={field} /></label>
      <Button disabled={busy}>Create ticket</Button>
    </form>
    {canManage && <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Add a reply template</summary>
      <form onSubmit={simpleForm("create_template")} className="mt-3 space-y-2">
        <label>Template title<input name="title" required maxLength={120} className={field} /></label>
        <label>Template text<textarea name="body" required maxLength={6000} className={field} /></label>
        <Button disabled={busy}>Save template</Button>
      </form>
    </details>}
    {loading ? <p role="status">Loading tickets…</p> : !tickets.length ? <p>No visible tickets.</p> :
      <ul className="space-y-2">{[...tickets].sort((a,b)=>({urgent:0,high:1,normal:2,low:3}[a.priority]??4)-({urgent:0,high:1,normal:2,low:3}[b.priority]??4) || Date.parse(a.sla_due_at)-Date.parse(b.sla_due_at)).map(ticket => <li key={ticket.id} className="rounded-xl border p-3">
        <button type="button" onClick={() => { setReply(""); setSelect(ticket.id); }} className="text-left font-semibold text-violet-700">{ticket.subject}</button>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600"><span>Ticket TKT-{ticket.id.slice(0,8).toUpperCase()}</span><span>{({open:"Open",in_progress:"In Progress",waiting:"Waiting on Customer",resolved:"Resolved",closed:"Closed"})[ticket.status]||ticket.status}</span><span className={"rounded-full border px-2 py-0.5 font-semibold "+(priorityStyle[ticket.priority]||priorityStyle.normal)}>{({urgent:"Urgent",high:"High",normal:"Normal",low:"Low"})[ticket.priority]||ticket.priority}</span><span>{ticket.channel}</span><span className={Date.parse(ticket.sla_due_at)<Date.now()?"font-semibold text-red-700":"text-slate-500"}>{slaLabel(ticket.sla_due_at)} · {new Date(ticket.sla_due_at).toLocaleString()}</span><span>Assignee: {members.find(member=>member.user_id===ticket.assignee)?.name||"Unassigned"}</span></div>
        {ticket.status !== "resolved" && ticket.status !== "closed" && Date.parse(ticket.sla_due_at) < Date.now() && <p className="text-xs font-semibold text-red-700">Past SLA {ticket.sla_escalated_at ? "· Escalated to workspace management" : ""}</p>}
      </li>)}</ul>}
    {selected && <section className="space-y-3 rounded-xl border bg-white p-3" aria-label="Ticket details">
      <h2 className="font-bold">{selected.subject}</h2>
      <Button type="button" variant="outline" onClick={async () => {
        try {
          await navigator.clipboard.writeText("Summarize ticket " + selected.id);
          setError("");
        } catch { setDetailError("Could not copy the Nova prompt."); }
      }}>Copy Nova prompt</Button>
      <p className="text-sm font-semibold">Ticket ID: TKT-{selected.id.slice(0,8).toUpperCase()}</p>
      <label>Status<select className={field} value={selected.status} disabled={busy}
        onChange={e => command("set_status", { ticket_id: selected.id, status: e.target.value })}>
        <option value="open">Open</option><option value="in_progress">In Progress</option><option value="waiting">Waiting on Customer</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>
      {canManage && <>
        <label>Ticket priority<select className={field} value={selected.priority} disabled={busy}
          onChange={e => command("set_priority", { ticket_id: selected.id, priority: e.target.value })}>
          {["low","normal","high","urgent"].map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Assignee<select className={field} value={selected.assignee || ""} disabled={busy}
          onChange={e => command("assign", { ticket_id: selected.id, assignee: e.target.value })}>
          <option value="">Unassigned</option>{members.filter(member => member.user_id).map(member => <option key={member.user_id} value={member.user_id}>{member.name}</option>)}
        </select></label>
        <form onSubmit={simpleForm("tag", { ticket_id: selected.id })} className="flex flex-wrap items-end gap-2">
          <label>Tag<input name="label" required maxLength={48} className={field} /></label><Button variant="outline" disabled={busy}>Add tag</Button>
        </form>
      </>}
      {detailLoading && <p role="status">Loading conversation and customer history…</p>}
      {detailError && <p role="alert" className="text-sm text-red-700">{detailError}</p>}
      {context.tags.length > 0 && <p className="text-xs">{context.tags.map(tag => tag.label).join(" · ")}</p>}
      {canManage && <form className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2" onSubmit={simpleForm("link_records",{ticket_id:selected.id})}>
        <label>Linked invoice<select name="invoice_id" defaultValue={selected.linked_invoice_id||""} className={field}><option value="">No invoice linked</option>{context.invoices.map(item=><option key={item.id} value={item.id}>{item.number} · {item.status}</option>)}</select></label>
        <label>Linked order<select name="order_id" defaultValue={selected.linked_order_id||""} className={field}><option value="">No order linked</option>{context.orders.map(item=><option key={item.id} value={item.id}>{item.order_number} · {item.status}</option>)}</select></label>
        <Button disabled={busy} className="sm:col-span-2">Save linked records</Button>
      </form>}
      {context.customer && <aside className="rounded-lg border p-3 text-sm">
        <h3 className="font-semibold">{context.customer.name} · Recent activity</h3>
        <p>Invoices</p>{context.invoices.map((invoice, index) => <p key={index}>{invoice.number} · {invoice.status}</p>)}
        {!context.invoices.length && <p>No visible invoices.</p>}
        <p>Orders</p>{context.orders.map((order, index) => <p key={index}>{order.order_number} · {order.status}</p>)}
        {!context.orders.length && <p>No visible orders.</p>}
      </aside>}
      {context.messages.length === 0 && !detailLoading && <p className="text-sm">No messages yet.</p>}
      {context.messages.map(message => <article key={message.id} className="border-t pt-2 text-sm">
        <p className="text-xs font-semibold">{message.is_internal ? "Internal note" : message.sender_type === "customer" ? "Customer" : "Support"}</p>
        <p className="whitespace-pre-wrap break-words">{message.body}</p>
      </article>)}
      <form className="space-y-2" onSubmit={async event => {
        event.preventDefault();
        const action = event.nativeEvent.submitter?.value || "note";
        if (await command(action, { ticket_id: selected.id, body: reply })) setReply("");
      }}>
        {templates.length > 0 && <label>Use a template<select className={field} value="" onChange={event => {
          const template = templates.find(item => item.id === event.target.value);
          if (template) setReply(template.body);
        }}><option value="">Choose a template</option>{templates.map(template => <option key={template.id} value={template.id}>{template.title}</option>)}</select></label>}
        <label>{selected.channel === "portal" ? "Reply or note" : "Internal note"}<textarea className={field} value={reply} onChange={e => setReply(e.target.value)} required maxLength={6000} /></label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} variant="outline" value="note">Save internal note</Button>
          {selected.channel === "portal" && <Button disabled={busy} value="reply">Send portal reply</Button>}
        </div>
      </form>
      <RecordTasks type="ticket" id={selected.id} />
    </section>}
  </PageShell>;
}


function CustomerCombobox({ customers, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = customers.find(customer => customer.id === value);
  const visible = customers.filter(customer =>
    [customer.name, customer.company].join(" ").toLowerCase().includes(query.trim().toLowerCase())
  ).slice(0, 30);
  return <div className="relative mt-1" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false);}}>
    <input
      type="search"
      className={field}
      value={open ? query : (selected ? [selected.name, selected.company].filter(Boolean).join(" · ") : "")}
      placeholder="Search customers by name or company…"
      aria-label="Search customer choices"
      aria-expanded={open}
      onFocus={() => { setQuery(""); setOpen(true); }}
      onChange={event => { setQuery(event.target.value); setOpen(true); }}
      onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}
    />
    <input type="hidden" name="customer_id" value={value || ""}/>
    {open && <div role="listbox" aria-label="Customer choices" className="absolute z-30 mt-1 max-h-56 w-full origin-top overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl animate-in fade-in slide-in-from-top-1 duration-150">
      <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-500 hover:bg-slate-50" onClick={() => { onChange(""); setQuery(""); setOpen(false); }}>No customer linked</button>
      {visible.map(customer => <button key={customer.id} type="button" role="option" aria-selected={customer.id === value}
        className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-blue-50"
        onClick={() => { onChange(customer.id); setQuery(""); setOpen(false); }}>
        <span className="block font-medium text-slate-800">{customer.name}</span>
        {customer.company && <span className="block text-xs text-slate-500">{customer.company}</span>}
      </button>)}
      {!visible.length && <p className="px-3 py-3 text-xs text-slate-500">No matching customers.</p>}
    </div>}
  </div>;
}
