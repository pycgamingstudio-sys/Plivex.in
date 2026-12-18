import { useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { SUPPORTED_CURRENCIES, isSupportedCurrency } from "@/lib/currency";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { LayoutTemplate, Plus, Trash2, ArrowRight, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "@/components/PageShell";
import InvoiceNavigation from "@/components/invoice/InvoiceNavigation";
import { KEYS, loadList, saveList, genId, loadState, saveState, loadLegacyList, clearLegacyList, persistedRecordId, refreshWorkspaceKey } from "@/lib/stores";
import { inputCls, btnPrimary, btnGhost } from "@/lib/ui";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const blank = { name: "", taxRate: 18, currency: "INR", notes: "", terms: "" };

export default function QuickTemplates() {
  const { user } = useAuth();
  const { confirm } = useBrandedDialog();
  const isIndiaWorkspace = user?.country_code === "IN";
  const currencyCode = isSupportedCurrency(user?.currency_code) ? user.currency_code : "INR";
  const [templates, setTemplates] = useState(() => loadList(KEYS.templates));
  const [legacyTemplates,setLegacyTemplates]=useState(()=>loadLegacyList(KEYS.templates));
  const [adding, setAdding] = useState(false);
  const [importing,setImporting]=useState(false);
  const [syncNotice,setSyncNotice]=useState("");
  const [syncError,setSyncError]=useState("");
  const navigate = useNavigate();
  const persist = (next) => { setTemplates(next); saveList(KEYS.templates, next); };
  const importLegacyTemplates = async () => {
    if (!legacyTemplates.length || importing) return;
    setImporting(true); setSyncNotice(""); setSyncError("");
    const currentTemplates=await refreshWorkspaceKey(KEYS.templates);setTemplates(currentTemplates);
    const fingerprint = (item) => JSON.stringify([String(item.name||"").trim(),Number(item.taxRate||0),String(item.currency||""),String(item.notes||""),String(item.terms||"")]);
    const pending = legacyTemplates.filter((legacy) => !currentTemplates.some((saved) => fingerprint(saved) === fingerprint(legacy)));
    if (!pending.length) {
      clearLegacyList(KEYS.templates); setLegacyTemplates([]); setSyncNotice("Your existing device templates are already in the workspace.");
      setImporting(false); return;
    }
    const staged = pending.map((item) => ({ ...item, id: genId("tpl") }));
    persist([...staged, ...currentTemplates]);
    const savedIds = await Promise.all(staged.map((item) => persistedRecordId(item.id)));
    setTemplates(await refreshWorkspaceKey(KEYS.templates));
    if (savedIds.every(Boolean)) {
      clearLegacyList(KEYS.templates); setLegacyTemplates([]);
      setSyncNotice(`${staged.length} device template${staged.length===1?"":"s"} imported into this workspace.`);
    } else {
      setLegacyTemplates(loadLegacyList(KEYS.templates));
      setSyncError("Some templates could not be imported. Your original device copies are preserved; retry after workspace access or sync is restored.");
    }
    setImporting(false);
  };
  const remove = async (id) => { const record = templates.find((template) => template.id === id); if (!record || !(await confirm(`Delete template “${record.name || "Untitled template"}”? This cannot be undone.`, { title: "Delete template?", confirmLabel: "Delete template", destructive: true }))) return; persist(templates.filter((template) => template.id !== id)); };
  const use = (tpl) => {
    const draft = loadState(KEYS.draft, {});
    saveState(KEYS.draft, { ...draft, taxRate: tpl.taxRate, currency: tpl.currency, notes: tpl.notes, terms: tpl.terms });
    navigate("/");
  };

  return (
    <PageShell icon={LayoutTemplate} title="Quick templates" subtitle="Reusable invoice defaults shared with your Main Workspace." group="sell" action={<button onClick={() => setAdding(true)} className={btnPrimary}><Plus className="h-3.5 w-3.5" />New template</button>}>
      <InvoiceNavigation />
      {legacyTemplates.length>0&&<div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold text-amber-950">{legacyTemplates.length} template{legacyTemplates.length===1?"":"s"} saved on this device</p><p className="mt-1 text-xs text-amber-900">Import them into your Main Workspace so they are available across your signed-in devices. Original copies stay on this device until import succeeds.</p></div><button type="button" onClick={importLegacyTemplates} disabled={importing} className="min-h-10 shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-950 disabled:opacity-50">{importing?"Importing…":"Import to workspace"}</button></div>}
      {syncNotice&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">{syncNotice}</p>}
      {syncError&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{syncError}</p>}
      {templates.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-10 text-center text-[13px] text-muted-foreground">No templates yet. Create one for recurring invoice layouts.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-start justify-between gap-2"><div><p className="text-[14px] font-bold">{t.name || "Untitled template"}</p><p className="text-[11px] text-muted-foreground">{isIndiaWorkspace ? "GST" : "Tax"} {t.taxRate}% · {t.currency}</p></div><button type="button" onClick={() => remove(t.id)} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10" aria-label={`Delete template ${t.name || "Untitled template"}`} title="Delete template"><Trash2 className="h-3.5 w-3.5" /></button></div>
              {(t.notes || t.terms) && <div className="mt-2 space-y-1 text-[11px] text-muted-foreground"><p className="line-clamp-2"><span className="font-semibold">Note:</span> {t.notes || "—"}</p><p className="line-clamp-2"><span className="font-semibold">Terms:</span> {t.terms || "—"}</p></div>}
              <button onClick={() => use(t)} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border py-2 text-[11px] font-bold text-primary hover:bg-secondary">Use template <ArrowRight className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      )}
      {adding && <TemplateModal onClose={() => setAdding(false)} onSave={(t) => { persist([{ ...t, id: genId("tpl") }, ...templates]); setAdding(false); }} currencyCode={currencyCode} isIndiaWorkspace={isIndiaWorkspace} />}
    </PageShell>
  );
}

function TemplateModal({ onClose, onSave, currencyCode, isIndiaWorkspace }) {
  const [form, setForm] = useState(() => ({ ...blank, currency: currencyCode, taxRate: isIndiaWorkspace ? 18 : 0 }));
  const [error,setError]=useState("");
  const dialogRef = useDialogA11y(true, onClose);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    const name=String(form.name||"").trim(), taxRate=Number(form.taxRate);
    if(!name){setError("Enter a template name.");return;}
    if(!Number.isFinite(taxRate)||taxRate<0||taxRate>100){setError("Enter a tax percentage from 0 to 100.");return;}
    if(!isSupportedCurrency(form.currency)){setError("Choose a supported currency.");return;}
    try { const saved=await onSave({...form,name,taxRate}); if(saved!==false)onClose(); }
    catch(issue) { setError(issue?.message||"Could not save this template to the workspace."); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="template-dialog-title" tabIndex={-1} className="max-h-[min(88dvh,700px)] w-full max-w-[440px] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-5 text-card-foreground shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 id="template-dialog-title" className="text-lg font-bold">New template</h3><button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 grid gap-3">
          <label className="block text-[12px] font-semibold text-muted-foreground">Template name<input className={inputCls} maxLength={120} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Consulting retainer" /></label>
          <div className="grid grid-cols-2 gap-3">
            {isIndiaWorkspace ? <label className="block text-[12px] font-semibold text-muted-foreground">GST rate<select className={inputCls} value={form.taxRate} onChange={(e) => set("taxRate", Number(e.target.value))}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select></label> : <label className="block text-[12px] font-semibold text-muted-foreground">Tax rate (%)<input type="number" min="0" max="100" step="0.01" className={inputCls} value={form.taxRate} onChange={(e) => set("taxRate", Number(e.target.value))} /></label>}
            <label className="block text-[12px] font-semibold text-muted-foreground">Currency<select className={inputCls} value={form.currency} onChange={(e) => set("currency", e.target.value)}>{SUPPORTED_CURRENCIES.map((currency) => <option key={currency.code} value={currency.code}>{currency.label}</option>)}</select></label>
          </div>
          <label className="block text-[12px] font-semibold text-muted-foreground">Default note<textarea maxLength={2000} className={`${inputCls} min-h-[64px]`} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></label>
          <label className="block text-[12px] font-semibold text-muted-foreground">Default terms<textarea maxLength={4000} className={`${inputCls} min-h-[64px]`} value={form.terms} onChange={(e) => set("terms", e.target.value)} /></label>
        </div>
        {error&&<p role="alert" className="mt-3 rounded-lg bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}
        <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className={btnGhost}>Cancel</button><button onClick={save} className={btnPrimary}>Save template</button></div>
      </div>
    </div>
  );
}