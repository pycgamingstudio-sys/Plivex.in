import PlanFeatureIcon from "@/components/PlanFeatureIcon";
import { useAuth } from "@/lib/AuthContext";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, Pencil, X, ArrowRight, UserPlus, Search, ChevronDown, ChevronRight, Users, Target, Wallet, Download } from "lucide-react";
import ClientRiskBadge from "@/components/ClientRiskBadge";
import { KEYS, loadList, saveList, removeItem, genId, refreshWorkspaceKey, persistedRecordId } from "@/lib/stores";
import { inputCls, btnGhost } from "@/lib/ui";
import { money2, btnAccent, subPill, Empty } from "@/lib/dashboardData";
import { paginate, totalPages } from "@/lib/paging";
import { usePaywall } from "@/lib/paywall";
import SummaryCard from "@/components/dashboard/SummaryCard";
import { getCountryExperience } from "@/global/countries/country-experience.js";
import { findDuplicateClient, appendLeadTimeline, filterAndSortClients, toClientCsv } from "@/global/crm/client-directory.js";
import { supabase, backend as api } from "@/api/backendClient";
import QuotationModal from "@/components/dashboard/sales/QuotationModal.jsx";
import { useToast } from "@/components/ui/use-toast";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const STAGES = ["New Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"];
const blankClient = { name: "", company: "", email: "", phone: "", gstin: "", address: "" };
const blankLead = { name: "", phone: "", email: "", company: "", source: "", requirement: "", value: "", nextFollowUpAt: "", lostReason: "", activityTimeline: [] };

const formatCurrencyTotals = (records, currencyCode) => {
  const totals = new Map();
  records.forEach((record) => {
    const currency = String(record.currencyCode || "").trim().toUpperCase();
    const amount = Number(record.value || 0);
    if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(amount)) return;
    totals.set(currency, (totals.get(currency) || 0) + amount);
  });
  return [...totals.entries()]
    .sort(([a], [b]) => a === currencyCode ? -1 : b === currencyCode ? 1 : a.localeCompare(b))
    .map(([currency, amount]) => money2(amount, currency))
    .join(" · ");
};

export default function CrmTab({ intent, initialSub, onConsumeIntent }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { confirm, prompt } = useBrandedDialog();
  const currencyCode = user?.currency_code || "INR";
  const locale = user?.locale_code || "en-IN";
  const countryExperience = getCountryExperience(user?.country_code);
  const registrationLabel = user?.country_code === "IN" ? "GSTIN" : (countryExperience?.business.registrationLabel || "Tax registration number");
  const recordedLeadAmount = (lead) => /^[A-Z]{3}$/.test(String(lead?.currencyCode || "").trim().toUpperCase())
    ? money2(lead.value, String(lead.currencyCode).trim().toUpperCase())
    : "Currency not recorded";
  const { requestAction, canAccess, openPaywall } = usePaywall();
  const [sub, setSub] = useState(initialSub === "leads" ? "leads" : "clients");
  useEffect(() => {
    if (initialSub) setSub(initialSub === "leads" ? "leads" : "clients");
  }, [initialSub]);
  const [clients, setClients] = useState(() => loadList(KEYS.clients));
  const [leads, setLeads] = useState(() => loadList(KEYS.leads));
  const [invoices] = useState(() => loadList(KEYS.history));
  const [clientModal, setClientModal] = useState(null);
  const [leadModal, setLeadModal] = useState(false);
  const [q, setQ] = useState("");
  const [clientFilter, setClientFilter] = useState("all");
  const [clientSort, setClientSort] = useState("recent");
  const [leadQuery, setLeadQuery] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const [convertingLeadId, setConvertingLeadId] = useState("");
  const [quotationLead, setQuotationLead] = useState(null);
  const canManageClients = ["admin", "manager"].includes(user?.role);
  const [clientsLoading, setClientsLoading] = useState(Boolean(user?.workspace_id));
  const navigate = useNavigate();

  useEffect(() => {
    if (intent === "new-client") { setSub("clients"); setClientModal({ ...blankClient }); onConsumeIntent(); }
    if (intent === "new-lead") { setSub("leads"); setLeadModal(true); onConsumeIntent(); }
  }, [intent]);

  useEffect(() => {
    let active = true;
    if (!user?.workspace_id) { setClients([]); setClientsLoading(false); return () => { active = false; }; }
    setClientsLoading(true);
    api.functions.invoke("workspaceRecords", { body: { table: "clients", action: "list" } })
      .then(({ data, error }) => {
        if (error) throw error;
        if (active) setClients(Array.isArray(data?.records) ? data.records : []);
      })
      .catch((error) => {
        if (active) toast({ title: "Clients could not load", description: error?.message || "Please retry after checking your connection.", variant: "destructive" });
      })
      .finally(() => { if (active) setClientsLoading(false); });
    return () => { active = false; };
  }, [user?.workspace_id]);
  const persistClients = (n) => setClients(n);
  const deleteClient = async (client) => {
    if (!canManageClients) { toast({ title: "Permission required", description: "Only workspace admins and managers can delete clients.", variant: "destructive" }); return; }
    if (!(await confirm("Delete client " + client.name + "? This cannot be undone.", { title: "Delete client?", destructive: true }))) return;
    const { data, error } = await api.functions.invoke("workspaceRecords", { body: { table: "clients", action: "delete", id: client.id } });
    if (error || !data?.ok) { toast({ title: "Client could not be deleted", description: error?.message || data?.error || "Please try again.", variant: "destructive" }); return; }
    setClients((current) => current.filter((item) => item.id !== client.id));
    toast({ title: "Client deleted", description: "The workspace client record was removed." });
  };
  const persistLeads = (n) => { setLeads(n); saveList(KEYS.leads, n); };
  const saveClient = async (entry) => {
    if (!canManageClients) { toast({ title: "Permission required", description: "Only workspace admins and managers can manage client records.", variant: "destructive" }); return; }
    if (!entry.name.trim()) { toast({ title: "Contact name required", description: "Enter a contact or client name.", variant: "destructive" }); return; }
    if (entry.email && !(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email.trim()))) { toast({ title: "Invalid client email", description: "Enter a valid client email address.", variant: "destructive" }); return; }
    if (findDuplicateClient(clients, entry, clientModal?.id)) { toast({ title: "Possible duplicate client", description: "A client with the same email, phone, or contact and company is already saved. Open the existing client instead of creating a duplicate.", variant: "destructive" }); return; }
    if (!requestAction()) return;
    const values = { name: entry.name.trim(), company: entry.company?.trim() || null, email: entry.email?.trim() || null, phone: entry.phone?.trim() || null, gstin: entry.gstin?.trim().toUpperCase() || null, address: entry.address?.trim() || null };
    const { data, error } = await api.functions.invoke("workspaceRecords", { body: { table: "clients", action: clientModal.id ? "update" : "create", ...(clientModal.id ? { id: clientModal.id } : {}), values } });
    if (error || !data?.record?.id) { toast({ title: "Client could not be saved", description: error?.message || data?.error || "The workspace did not return a saved client.", variant: "destructive" }); return; }
    setClients((current) => clientModal.id
      ? current.map((client) => client.id === clientModal.id ? data.record : client)
      : [data.record, ...current]);
    setClientModal(null);
  };
  const saveLead = (entry) => {
    if (!entry.name.trim()) { toast({ title: "Lead name required", description: "Enter a lead name.", variant: "destructive" }); return; }
    if (entry.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email.trim())) { toast({ title: "Invalid lead email", description: "Enter a valid lead email address.", variant: "destructive" }); return; }
    if (entry.value !== "" && (!Number.isFinite(Number(entry.value)) || Number(entry.value) < 0)) { toast({ title: "Invalid lead value", description: "Lead value must be a valid non-negative amount.", variant: "destructive" }); return; }
    if (entry.nextFollowUpAt && Number.isNaN(new Date(entry.nextFollowUpAt).getTime())) { toast({ title: "Invalid follow-up date", description: "Choose a valid follow-up date and time.", variant: "destructive" }); return; }
    if (!requestAction()) return;
    const score = Math.min(100, (entry.email.trim() ? 15 : 0) + (entry.phone.trim() ? 20 : 0)
      + (entry.company.trim() ? 15 : 0) + (entry.requirement.trim() ? 20 : 0)
      + (Number(entry.value) > 0 ? 20 : 0) + (entry.nextFollowUpAt ? 10 : 0));
    const nextFollowUpAt = entry.nextFollowUpAt ? new Date(entry.nextFollowUpAt).toISOString() : null;
    const createdAt = new Date().toISOString();
    persistLeads([{ ...entry, currencyCode, nextFollowUpAt, score, id: genId("lead"), stage: "New Lead", value: Number(entry.value) || 0, lostReason: "", activityTimeline: [{ at: createdAt, type: "created", label: "Lead created in CRM" }] }, ...leads]);
    setLeadModal(false);
  };
  const moveLead = async (id, stage) => {
    const lead = leads.find((item) => item.id === id);
    if (!lead || lead.stage === stage) return;
    const reason = stage === "Lost" ? await prompt("Lost reason (optional):", { title: "Mark lead as Lost", defaultValue: lead.lostReason || "", required: false, confirmLabel: "Save stage" }) : lead.lostReason || "";
    if (reason === null) return;
    const lostReason = String(reason).trim().slice(0, 500);
    const activityTimeline = appendLeadTimeline(lead, { type: "stage_changed", label: "Stage changed from " + lead.stage + " to " + stage, fromStage: lead.stage, toStage: stage, ...(stage === "Lost" ? { reason: lostReason } : {}) });
    persistLeads(leads.map((item) => item.id === id ? { ...item, stage, lostReason, activityTimeline } : item));
  };
  const convertWonLeadToCustomer = async (lead) => {
    if (!user?.workspace_id || !lead?.id || convertingLeadId) return;
    setConvertingLeadId(lead.id);
    try {
      const persistedId = await persistedRecordId(lead.id);
      if (!persistedId) throw new Error("This lead is still syncing. Wait a moment and try again.");
      const { data, error } = await supabase.rpc("main_workspace_convert_lead_to_client", { p_workspace_id: user.workspace_id, p_lead_id: persistedId });
      if (error) throw error;
      if (data?.ok !== true) throw new Error(data?.reason || "Lead could not be converted to a customer.");
      const [nextClients, nextLeads] = await Promise.all([refreshWorkspaceKey(KEYS.clients), refreshWorkspaceKey(KEYS.leads)]);
      setClients(nextClients || []); setLeads(nextLeads || []);
      toast({ title: data.duplicate ? "Lead already linked" : "Lead converted", description: data.duplicate ? "This lead was already linked to an existing customer." : "Lead converted to customer successfully." });
    } catch (error) { toast({ title: "Lead conversion failed", description: error?.message || "Could not convert this lead. Please try again.", variant: "destructive" }); }
    finally { setConvertingLeadId(""); }
  };
  const invoiceFor = (c) => { localStorage.setItem(KEYS.pendingClient, JSON.stringify({ name: c.name, company: c.company, email: c.email, phone: c.phone, gstin: c.gstin, address: c.address })); navigate("/invoice-builder"); };

  const filteredClients = useMemo(() => filterAndSortClients(clients, q, clientFilter, clientSort), [clients, q, clientFilter, clientSort]);
  const exportClients = () => {
    if (!filteredClients.length) return;
    const blob = new Blob(["\uFEFF", toClientCsv(filteredClients)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "plivex-clients-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };
  const rows = paginate(filteredClients, page);
  const pages = totalPages(filteredClients);

  const activeLeads = leads.filter((l) => !["Won", "Lost"].includes(l.stage));
  const pipelineValue = formatCurrencyTotals(activeLeads, currencyCode) || money2(0, currencyCode);
  const leadsByStage = useMemo(() => {
    const query = leadQuery.trim().toLowerCase();
    const groups = Object.fromEntries(STAGES.map((stage) => [stage, []]));
    leads.forEach((lead) => {
      const haystack = [lead.name, lead.company, lead.phone, lead.email, lead.requirement].join(" ").toLowerCase();
      if ((!query || haystack.includes(query)) && groups[lead.stage]) groups[lead.stage].push(lead);
    });
    return groups;
  }, [leads, leadQuery]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard label="Total Clients" value={String(clients.length)} gradient="bg-gradient-to-br from-[#1749D8] to-[#123BB0]" icon={Users} badge="directory" />
        <SummaryCard label="Active Leads" value={String(activeLeads.length)} gradient="bg-gradient-to-br from-[#2563EB] to-[#3B82F6]" icon={Target} badge="open" />
        <SummaryCard label="Pipeline Value" value={pipelineValue} gradient="bg-gradient-to-br from-[#059669] to-[#10B981]" icon={Wallet} badge="forecast" />
      </div>

      <div className="flex gap-1.5 rounded-xl border border-[#E5E7EB] bg-white p-1.5">
        <button onClick={() => { setSub("clients"); setPage(1); }} className={subPill(sub, "clients")}>Clients Directory</button>
        <button onClick={() => setSub("leads")} className={subPill(sub, "leads")}>Lead Management</button>
      </div>

      {sub === "clients" ? (
        <div className="plivex-hover-lift overflow-hidden rounded-2xl border border-[#E8E7EF] bg-white shadow-[0_1px_2px_rgba(24,24,40,.03),0_8px_24px_rgba(24,24,40,.035)]">
          <div className="flex flex-col gap-3 border-b border-[#E8E7EF] bg-[#FCFBFE] p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative max-w-xs flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search clients…" aria-label="Search clients" className={`${inputCls} pl-9`} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Filter clients" value={clientFilter} onChange={(e) => { setClientFilter(e.target.value); setPage(1); }} className={`${inputCls} w-auto min-w-32`}><option value="all">All clients</option><option value="companies">Companies</option><option value="individuals">Individuals</option><option value="with-email">With email</option><option value="with-phone">With phone</option></select>
              <select aria-label="Sort clients" value={clientSort} onChange={(e) => { setClientSort(e.target.value); setPage(1); }} className={`${inputCls} w-auto min-w-36`}><option value="recent">Recently added</option><option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option></select>
              <button type="button" disabled={!filteredClients.length} onClick={exportClients} className={btnGhost}><Download className="h-3.5 w-3.5" />Export CSV</button>
              {canManageClients && <button onClick={() => setClientModal({ ...blankClient })} className={btnAccent}><Plus className="h-3.5 w-3.5" />Add client</button>}
            </div>
          </div>

          {clientsLoading ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500" role="status">Loading workspace clients…</div>
          ) : filteredClients.length === 0 ? (
            <Empty label="No clients match your search. Add a client to invoice them in one click." />
          ) : (
            <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px] text-left text-[12px]">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="w-8 px-3 py-2.5" />
                    <th className="px-3 py-2.5">Contact / Client Name</th>
                    <th className="px-3 py-2.5">Company Name</th>
                    <th className="px-3 py-2.5">Contact</th>
                    <th className="px-3 py-2.5">{registrationLabel}</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {rows.map((c) => {
                    const open = expanded === c.id;
                    const history = invoices.filter((it) => it.clientName === c.name);
                    return (
                      <Fragment key={c.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="px-3 py-3">
                            <button onClick={() => setExpanded(open ? null : c.id)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="Expand">
                              {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-bold text-slate-900">{c.name}</p>
                            <ClientRiskBadge clientName={c.name} />
                          </td>
                          <td className="px-3 py-3 text-slate-500">{c.company || "—"}</td>
                          <td className="px-3 py-3 text-slate-500">{c.email || "—"}{c.phone ? ` · ${c.phone}` : ""}</td>
                          <td className="px-3 py-3 font-mono-ui text-slate-500">{c.gstin || "—"}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button onClick={() => invoiceFor(c)} className="inline-flex min-w-max shrink-0 whitespace-nowrap items-center gap-1 rounded-lg bg-[#1749D8] px-3 py-1.5 text-[11px] font-bold leading-5 text-white hover:bg-[#123BB0]"><ArrowRight className="h-3 w-3" />Invoice</button>
                              {canManageClients && <button onClick={() => setClientModal({ ...c })} className="rounded-lg border border-[#E5E7EB] p-1.5 text-slate-500 hover:bg-slate-50" aria-label="Edit"><Pencil className="h-3.5 w-3.5" /></button>}
                              {canManageClients && <button onClick={() => deleteClient(c)} className="rounded-lg border border-[#E5E7EB] p-1.5 text-red-500 hover:bg-red-50" aria-label="Delete client"><Trash2 className="h-3.5 w-3.5" /></button>}
                            </div>
                          </td>
                        </tr>
                        {open && (
                          <tr className="bg-slate-50/60">
                            <td />
                            <td colSpan={5} className="px-3 py-4">
                              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Client history ({history.length} invoice{history.length !== 1 ? "s" : ""})</p>
                              {history.length === 0 ? (
                                <p className="rounded-lg bg-white px-3 py-2 text-[11px] text-slate-400">No invoices raised for this client yet.</p>
                              ) : (
                                <div className="grid gap-1.5 sm:grid-cols-2">
                                  {history.map((it) => (
                                    <div key={it.id} className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 text-[11px]">
                                      <span className="text-slate-700">{it.number} · {it.issueDate || "—"}</span>
                                      <span className="font-semibold text-slate-900">{money2(it.total, it.currency || currencyCode)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {c.address && <p className="mt-3 rounded-lg bg-white px-3 py-2 text-[11px] text-slate-500"><span className="text-slate-400">Address: </span>{c.address}</p>}
                              <div className="mt-2"><ClientRiskBadge clientName={c.name} showAdvice /></div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="space-y-2.5 p-3 md:hidden">
              {rows.map((client) => {
                const clientOpen = expanded === client.id;
                const clientInvoices = invoices.filter((invoice) => invoice.clientName === client.name);
                return <article key={client.id} className="rounded-xl border border-[#E8E7EF] bg-gradient-to-br from-white to-[#FAF9FF] p-3.5">
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words text-[13px] font-bold text-slate-900">{client.name}</p><p className="mt-0.5 text-[10px] text-slate-500">{client.company || "Individual client"}</p><p className="mt-1 break-all text-[10px] text-slate-500">{client.email || "No email"}{client.phone ? " · " + client.phone : ""}</p></div><button type="button" onClick={() => setExpanded(clientOpen ? null : client.id)} className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600">{clientOpen ? "Hide details" : "Details"}</button></div>
                  {clientOpen && <div className="mt-3 rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Invoice history · {clientInvoices.length}</p>{clientInvoices.length ? clientInvoices.slice(0, 5).map((invoice) => <div key={invoice.id} className="flex items-center justify-between gap-2 border-b border-slate-200 py-2 text-[10px] last:border-0"><span className="text-slate-600">{invoice.number} · {invoice.issueDate || "—"}</span><strong className="text-slate-800">{money2(invoice.total, invoice.currency || currencyCode)}</strong></div>) : <p className="mt-2 text-[11px] text-slate-500">No invoices recorded.</p>}{client.address && <p className="mt-2 text-[10px] text-slate-500">{client.address}</p>}</div>}
                  <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => invoiceFor(client)} className="min-h-9 rounded-lg bg-[#1749D8] px-3 text-[11px] font-bold text-white">Create invoice</button>{canManageClients && <button type="button" onClick={() => setClientModal({ ...client })} className="min-h-9 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700">Edit</button>}{canManageClients && <button type="button" onClick={() => deleteClient(client)} className="min-h-9 rounded-lg border border-rose-100 px-3 text-[11px] font-semibold text-rose-700">Delete</button>}</div>
                </article>;
              })}
            </div>
            </>
          )}

          <div className="flex items-center justify-between border-t border-[#E5E7EB] px-4 py-3 text-[11px] text-slate-500">
            <span>{filteredClients.length} client{filteredClients.length !== 1 ? "s" : ""}</span>
            <div className="flex items-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-semibold text-slate-500 disabled:opacity-40 hover:bg-slate-50">Prev</button>
              <span className="font-mono-ui">Page {page}/{pages}</span>
              <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-semibold text-slate-500 disabled:opacity-40 hover:bg-slate-50">Next</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div className="relative min-w-0 flex-1 sm:max-w-sm"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input value={leadQuery} onChange={(event) => setLeadQuery(event.target.value)} placeholder="Search leads by name, company or contact…" aria-label="Search leads" className={inputCls + " pl-9"} /></div><button onClick={() => setLeadModal(true)} className={`relative pe-10 ${btnAccent}`}><UserPlus className="h-3.5 w-3.5" />Add new lead<PlanFeatureIcon feature="lead_pipeline" /></button></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STAGES.map((stage) => {
              const items = leadsByStage[stage] || [];
              const stageValue = formatCurrencyTotals(items, currencyCode);
              return (
                <div key={stage} className="rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-sm">
                  <div className="mb-3 flex items-center justify-between"><h4 className="text-[12px] font-bold text-slate-700">{stage}</h4><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{items.length}</span></div>
                  {stageValue && <p className="mb-2 text-[11px] font-bold text-[#1749D8]">{stageValue}</p>}
                  <div className="space-y-2">
                    {items.map((l) => (
                      <div key={l.id} className="rounded-xl border border-[#E5E7EB] p-3">
                        <p className="text-[12px] font-bold text-slate-900">{l.name}</p>
                        <p className="text-[10px] text-slate-400">{l.company || l.phone || "—"}</p>
                        <p className="mt-1 text-[9px] font-semibold text-slate-500">Lead score: {Number(l.score || 0)}/100</p>
                        {l.nextFollowUpAt && <p className="text-[9px] text-slate-600">Follow-up: {new Date(l.nextFollowUpAt).toLocaleString(locale)} <span className={new Date(l.nextFollowUpAt).getTime() < Date.now() ? "ml-1 font-bold text-rose-600" : "ml-1 font-semibold text-emerald-700"}>{new Date(l.nextFollowUpAt).getTime() < Date.now() ? "Overdue" : "Upcoming"}</span></p>}
                        <p className="mt-1 text-[11px] text-slate-500">{l.requirement || "—"}</p>
                        <p className="mt-1 text-[12px] font-bold text-[#1749D8]">{recordedLeadAmount(l)}</p>
                        {l.stage === "Lost" && l.lostReason && <p className="mt-1 rounded-md bg-rose-50 px-2 py-1 text-[10px] text-rose-700">Lost reason: {l.lostReason}</p>}
                        {Array.isArray(l.activityTimeline) && l.activityTimeline.length > 0 && <details className="mt-2 rounded-lg bg-slate-50 px-2 py-1.5"><summary className="cursor-pointer text-[10px] font-semibold text-slate-600">Activity history · {l.activityTimeline.length}</summary><ol className="mt-2 space-y-1.5">{l.activityTimeline.slice(-5).reverse().map((event, index) => <li key={String(event.at || index) + "-" + index} className="text-[10px] text-slate-500"><span className="font-semibold text-slate-700">{event.label || event.type}</span><span className="ml-1">{event.at ? new Date(event.at).toLocaleString(locale) : ""}</span>{event.reason && <p className="text-rose-700">Reason: {event.reason}</p>}</li>)}</ol></details>}
                        {stage === "Won" && <div className="mt-2 flex flex-wrap gap-1"><button type="button" disabled={convertingLeadId === l.id} onClick={() => convertWonLeadToCustomer(l)} className="rounded-md bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-700 disabled:opacity-50">{convertingLeadId === l.id ? "Converting…" : "Convert to customer"}</button><button type="button" onClick={() => invoiceFor(l)} className="min-w-max shrink-0 whitespace-nowrap rounded-md bg-blue-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-blue-700">Create invoice</button><button type="button" onClick={() => setQuotationLead(l)} className="rounded-md bg-indigo-50 px-2 py-1 text-[9px] font-semibold text-indigo-700">Create quotation</button></div>}
                        <div className="mt-2 flex flex-wrap gap-1">
                          {STAGES.filter((s) => s !== stage).map((s) => <button key={s} onClick={() => moveLead(l.id, s)} className="rounded-md bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-600 hover:bg-slate-200">→ {s}</button>)}
                          <button onClick={async () => { if (await confirm("Delete lead " + l.name + "? This cannot be undone.", { title: "Delete lead?", destructive: true })) persistLeads(removeItem(KEYS.leads, l.id)); }} className="rounded-md bg-red-50 px-2 py-1 text-[9px] font-semibold text-red-500 hover:bg-red-100" aria-label={"Delete lead " + l.name}>Delete</button>
                        </div>
                      </div>
                    ))}
                    {items.length === 0 && <p className="py-4 text-center text-[10px] text-slate-300">No leads</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {clientModal && <ClientModal value={clientModal} onClose={() => setClientModal(null)} onSave={saveClient} registrationLabel={registrationLabel} />}
      {leadModal && <LeadModal currencyCode={currencyCode} onClose={() => setLeadModal(false)} onSave={saveLead} />}
      {quotationLead && <QuotationModal workspaceId={user?.workspace_id} currencyCode={currencyCode} countryCode={user?.country_code || ""} initialClient={quotationLead} canPremiumDesigns={canAccess("premium_designs")} onLockedDesign={() => openPaywall("Premium quotation designs require an eligible plan.")} onClose={() => setQuotationLead(null)} onSave={(quotation) => { if (!requestAction()) return; saveList(KEYS.quotations, [quotation, ...loadList(KEYS.quotations)]); persistLeads(leads.map((item) => item.id === quotationLead.id ? { ...item, activityTimeline: appendLeadTimeline(item, { type: "quotation_created", label: "Quotation created: " + quotation.number }) } : item)); setQuotationLead(null); toast({ title: "Quotation created", description: "Quotation created for " + quotation.clientName + "." }); }} />}
    </div>
  );
}

function ClientModal({ value, onClose, onSave, registrationLabel = "Tax registration number" }) {
  const [form, setForm] = useState(value);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="client-modal-title" className="max-h-[calc(100dvh-2rem)] w-full max-w-[440px] overflow-y-auto overscroll-contain rounded-2xl border border-[#E8E7EF] bg-white p-5 shadow-[0_24px_72px_rgba(15,23,42,.18)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 id="client-modal-title" className="text-lg font-bold text-slate-900">{value.id ? "Edit client" : "Add client"}</h3><button type="button" onClick={onClose} aria-label="Close client form" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-[12px] font-semibold text-slate-500">Contact / Client Name<input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Client name" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Company Name<input className={inputCls} value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Company" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Email<input className={inputCls} value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="email@client.com" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Phone<input className={inputCls} value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+country code" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">{registrationLabel}<input className={inputCls} value={form.gstin} onChange={(e) => set("gstin", e.target.value)} placeholder={registrationLabel === "GSTIN" ? "22AAAAA0000A1Z5" : "Enter tax registration number"} /></label>
        </div>
        <label className="mt-3 block text-[12px] font-semibold text-slate-500">Address<textarea className={`${inputCls} min-h-[64px]`} value={form.address} onChange={(e) => set("address", e.target.value)} /></label>
        <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className={btnGhost}>Cancel</button><button onClick={() => onSave(form)} className={btnAccent}>Save client</button></div>
      </div>
    </div>
  );
}

function LeadModal({ currencyCode, onClose, onSave }) {
  const [form, setForm] = useState(blankLead);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/45 p-2 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="lead-modal-title" className="my-1 flex max-h-[calc(100dvh-0.5rem)] w-full max-w-[480px] flex-col overflow-hidden rounded-2xl border border-[#E8E7EF] bg-white shadow-[0_24px_72px_rgba(15,23,42,.18)] sm:my-0 sm:max-h-[min(88dvh,760px)] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-blue-700">Lead pipeline</p><h3 id="lead-modal-title" className="mt-0.5 text-lg font-bold text-slate-900">Add new lead</h3></div>
          <button type="button" onClick={onClose} aria-label="Close add lead" className="shrink-0 rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600 sm:col-span-2">Lead name<input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Lead name" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600">Company<input className={inputCls} value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Business name" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600">Phone<input type="tel" className={inputCls} value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+1 555 0100" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600">Email<input type="email" className={inputCls} value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="lead@example.com" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600">Lead source<input className={inputCls} value={form.source} onChange={(e) => set("source", e.target.value)} placeholder="Referral, website, walk-in…" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600 sm:col-span-2">Requirement<input className={inputCls} value={form.requirement} onChange={(e) => set("requirement", e.target.value)} placeholder="What do they need?" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600">Estimated value ({currencyCode})<input type="number" inputMode="decimal" min="0" className={inputCls} value={form.value} onChange={(e) => set("value", e.target.value)} placeholder="0" /></label>
            <label className="block min-w-0 text-[12px] font-semibold text-slate-600">Next follow-up<input type="datetime-local" className={inputCls} value={form.nextFollowUpAt} onChange={(e) => set("nextFollowUpAt", e.target.value)} /></label>
          </div>
        </div>
        <footer className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button><button type="button" onClick={() => onSave(form)} className={`relative pe-10 ${btnAccent}`}>Save lead<PlanFeatureIcon feature="lead_pipeline" /></button>
        </footer>
      </section>
    </div>
  );
}