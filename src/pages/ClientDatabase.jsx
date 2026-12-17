import { useState } from "react";
import { useToast } from "@/components/ui/use-toast";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { Users, Plus, Pencil, Trash2, X } from "lucide-react";
import PageShell from "@/components/PageShell";
import { KEYS, loadList, saveList, genId } from "@/lib/stores";
import { inputCls, btnPrimary, btnGhost } from "@/lib/ui";
import { usePaywall } from "@/lib/paywall";
import { useAuth } from "@/lib/AuthContext";
import { getCountryExperience } from "@/global/countries/country-experience.js";
import { findDuplicateClient } from "@/global/crm/client-directory.js";

const blank = { name: "", company: "", email: "", phone: "", gstin: "", address: "" };

export default function ClientDatabase() {
  const { user } = useAuth();
  const { toast } = useToast();
  const countryExperience = getCountryExperience(user?.country_code);
  const isIndiaWorkspace = user?.country_code === "IN";
  const registrationLabel = isIndiaWorkspace ? "GSTIN" : (countryExperience?.business.registrationLabel || "Tax registration number");
  const phonePrefix = countryExperience?.phoneCode || "";
  const { limits, usage, remaining, openPaywall } = usePaywall();
  const [clients, setClients] = useState(() => loadList(KEYS.clients));
  const [editing, setEditing] = useState(null);
  const persist = (next) => { setClients(next); saveList(KEYS.clients, next); };
  const save = (entry) => {
    if (!entry.name.trim()) { toast({ title: "Contact name required", description: "Enter a contact or client name.", variant: "destructive" }); return; }
    if (entry.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email.trim())) { toast({ title: "Invalid email address", description: "Enter a valid client email address.", variant: "destructive" }); return; }
    if (findDuplicateClient(clients, entry, editing?.id)) { toast({ title: "Possible duplicate client", description: "A client with the same email, phone, or contact and company is already saved. Open the existing client instead of creating a duplicate.", variant: "destructive" }); return; }
    if (!editing?.id && Number.isFinite(remaining("clients")) && remaining("clients") <= 0) { openPaywall("Client limit reached for your current plan."); return; }
    const next = editing?.id ? clients.map((c) => (c.id === editing.id ? { ...entry, id: editing.id } : c)) : [{ ...entry, id: genId("client") }, ...clients];
    persist(next); setEditing(null);
  };
  const remove = (id) => persist(clients.filter((c) => c.id !== id));

  return (
    <PageShell icon={Users} title="Client database" subtitle="Reuse client details across invoices in a couple of taps." action={<button disabled={Number.isFinite(remaining("clients")) && remaining("clients") <= 0} onClick={() => Number.isFinite(remaining("clients")) && remaining("clients") <= 0 ? openPaywall("Client limit reached for your current plan.") : setEditing({ ...blank })} className={btnPrimary}><Plus className="h-3.5 w-3.5" />Add client</button>}>
      <div className="mb-4 rounded-xl border bg-card p-3 text-xs"><div className="flex justify-between"><span className="font-semibold">Clients used</span><span className="font-bold">{Number(usage.clients ?? clients.length)}/{Number(limits.clients ?? 20)}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${Number(usage.clients ?? clients.length) / Number(limits.clients ?? 20) >= 1 ? "bg-rose-500" : Number(usage.clients ?? clients.length) / Number(limits.clients ?? 20) >= 0.8 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${Math.min(100, Number(usage.clients ?? clients.length) / Number(limits.clients ?? 20) * 100)}%` }} /></div>{Number(usage.clients ?? clients.length) / Number(limits.clients ?? 20) >= 0.8 && <p className="mt-1 text-amber-600">{Number(usage.clients ?? clients.length) >= Number(limits.clients ?? 20) ? "Plan limit reached" : "Usage limit warning"}</p>}</div>
      {clients.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-10 text-center text-[13px] text-muted-foreground">No clients saved yet. Add your first client to speed up invoicing.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {clients.map((c) => (
            <div key={c.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-start justify-between gap-2"><div><p className="text-[14px] font-bold">{c.name || "Unnamed"}</p>{c.company && <p className="text-[11px] text-muted-foreground">{c.company}</p>}</div><div className="flex gap-1"><button onClick={() => setEditing({ ...c })} className="rounded-md p-1.5 hover:bg-secondary" aria-label="Edit"><Pencil className="h-3.5 w-3.5" /></button><button onClick={() => remove(c.id)} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10" aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></button></div></div>
              <div className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
                {c.email && <p>{c.email}</p>}
                {c.phone && <p>{c.phone}</p>}
                {c.gstin && <p className="font-mono-ui">{registrationLabel} {c.gstin}</p>}
                {c.address && <p className="whitespace-pre-line">{c.address}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <ClientModal value={editing} onClose={() => setEditing(null)} onSave={save} registrationLabel={registrationLabel} phonePrefix={phonePrefix} isIndiaWorkspace={isIndiaWorkspace} />}
    </PageShell>
  );
}

function ClientModal({ value, onClose, onSave, registrationLabel, phonePrefix, isIndiaWorkspace }) {
  const [form, setForm] = useState(value);
  const dialogRef = useDialogA11y(true, onClose);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="client-dialog-title" tabIndex={-1} className="max-h-[min(88dvh,700px)] w-full max-w-[440px] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-5 text-card-foreground shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 id="client-dialog-title" className="text-lg font-bold">{value.id ? "Edit client" : "Add client"}</h3><button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-[12px] font-semibold text-muted-foreground">Contact / Client Name<input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Client name" /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Company Name<input className={inputCls} value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Company (optional)" /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Email<input className={inputCls} value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="accounts@client.com" /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Phone<input className={inputCls} value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder={phonePrefix} /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">{registrationLabel}<input className={inputCls} value={form.gstin} onChange={(e) => set("gstin", e.target.value)} placeholder={isIndiaWorkspace ? "22AAAAA0000A1Z5" : `Enter ${registrationLabel}`} /></label>
        </div>
        <label className="mt-3 block text-[12px] font-semibold text-muted-foreground">Address<textarea className={`${inputCls} min-h-[64px]`} value={form.address} onChange={(e) => set("address", e.target.value)} /></label>
        <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className={btnGhost}>Cancel</button><button onClick={() => onSave(form)} className={btnPrimary}>Save client</button></div>
      </div>
    </div>
  );
}