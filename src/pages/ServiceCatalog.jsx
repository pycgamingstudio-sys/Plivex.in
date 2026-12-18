import { useMemo, useState } from "react";
import { Package, Plus, Pencil, Trash2, X, Search, Layers3 } from "lucide-react";
import PageShell from "@/components/PageShell";
import StockTab from "@/components/dashboard/StockTab";
import { useAuth } from "@/lib/AuthContext";
import { formatMoney, isSupportedCurrency } from "@/lib/currency";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { KEYS, loadList, saveList, genId } from "@/lib/stores";
import { inputCls, btnPrimary, btnGhost } from "@/lib/ui";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const blank = { name: "", rate: "", gstRate: 18, description: "" };

export default function ServiceCatalog() {
  const { user } = useAuth();
  const { confirm } = useBrandedDialog();
  const isIndiaWorkspace = user?.country_code === "IN";
  const currencyCode = isSupportedCurrency(user?.currency_code) ? user.currency_code : "INR";
  const taxLabel = isIndiaWorkspace ? "GST rate" : "Tax rate (%)";
  const [activeTab, setActiveTab] = useState("items");
  const [services, setServices] = useState(() => loadList(KEYS.services));
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const filteredServices = useMemo(() => services.filter((service) =>
    [service.name, service.description].some((value) => String(value || "").toLowerCase().includes(query.trim().toLowerCase()))
  ), [services, query]);
  const persist = (next) => { setServices(next); saveList(KEYS.services, next); };
  const remove = async (id) => {
    const record = services.find((service) => service.id === id);
    if (!record || !(await confirm(`Delete service “${record.name}”? This cannot be undone.`, { title: "Delete service?", confirmLabel: "Delete service", destructive: true }))) return;
    persist(services.filter((service) => service.id !== id));
  };
  const save = (entry) => {
    const name = String(entry.name || "").trim();
    const rate = Number(entry.rate);
    const taxRate = Number(entry.gstRate);
    if (!name) { setError("Enter a service name."); return; }
    if (!Number.isFinite(rate) || rate < 0) { setError("Enter a valid non-negative service rate."); return; }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) { setError("Enter a tax percentage from 0 to 100."); return; }
    const next = editing?.id
      ? services.map((service) => service.id === editing.id ? { ...entry, name, rate, gstRate: taxRate, id: editing.id } : service)
      : [{ ...entry, name, rate, gstRate: taxRate, id: genId("svc") }, ...services];
    persist(next);
    setEditing(null);
    setError("");
  };

  return (
    <PageShell icon={Package} title="Items & services" subtitle="One catalogue for products, stock-aware items and reusable services." group="sell" action={activeTab === "services" ? <button onClick={() => { setError(""); setEditing({ ...blank, gstRate: isIndiaWorkspace ? 18 : 0 }); }} className={btnPrimary}><Plus className="h-3.5 w-3.5" />Add service</button> : null}>
      <div className="mb-4 flex flex-wrap gap-2 rounded-2xl border bg-card p-1.5" role="tablist" aria-label="Catalogue types">
        <button id="catalog-items-tab" type="button" role="tab" aria-selected={activeTab === "items"} aria-controls="catalog-items-panel" onClick={() => setActiveTab("items")} className={`min-h-11 rounded-xl px-4 text-sm font-semibold transition-colors ${activeTab === "items" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted"}`}>
          <span className="inline-flex items-center gap-2"><Package className="h-4 w-4" />Products & stock</span>
        </button>
        <button id="catalog-services-tab" type="button" role="tab" aria-selected={activeTab === "services"} aria-controls="catalog-services-panel" onClick={() => setActiveTab("services")} className={`min-h-11 rounded-xl px-4 text-sm font-semibold transition-colors ${activeTab === "services" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted"}`}>
          <span className="inline-flex items-center gap-2"><Layers3 className="h-4 w-4" />Services <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] tabular-nums">{services.length}</span></span>
        </button>
      </div>

      {activeTab === "items" ? (
        <section id="catalog-items-panel" role="tabpanel" aria-labelledby="catalog-items-tab" className="space-y-3">
          <div className="rounded-xl border bg-card p-3 sm:p-4">
            <h2 className="text-sm font-bold">Products & inventory</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Use the existing workspace stock catalogue for SKUs, barcodes, variants, units, images, quantities and low-stock alerts. Changes stay connected to invoice stock handling and fulfilment.</p>
          </div>
          <StockTab />
        </section>
      ) : (
        <section id="catalog-services-panel" role="tabpanel" aria-labelledby="catalog-services-tab" className="space-y-3">
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <div><h2 className="text-sm font-bold">Reusable services</h2><p className="mt-1 text-xs text-muted-foreground">Save standard service descriptions and rates for faster quotations and invoicing.</p></div>
            <label className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><input aria-label="Search services" className={`${inputCls} pl-9`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search services…" /></label>
          </div>
          {filteredServices.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card p-10 text-center">
              <Layers3 className="mx-auto h-7 w-7 text-muted-foreground" />
              <p className="mt-3 text-sm font-semibold">{services.length ? "No matching services" : "No services saved yet"}</p>
              <p className="mt-1 text-xs text-muted-foreground">{services.length ? "Try another name or description." : "Create a reusable service with its standard rate."}</p>
              {!services.length && <button type="button" onClick={() => setEditing({ ...blank, gstRate: isIndiaWorkspace ? 18 : 0 })} className={`${btnPrimary} mt-4`}><Plus className="h-3.5 w-3.5" />Add your first service</button>}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredServices.map((service) => (
                <article key={service.id} className="rounded-2xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><h3 className="break-words text-sm font-bold">{service.name}</h3><p className="mt-1 text-[11px] text-muted-foreground">{isIndiaWorkspace ? "GST" : "Tax"} {service.gstRate}%</p></div>
                    <div className="flex shrink-0 gap-1">
                      <button type="button" onClick={() => { setError(""); setEditing({ ...service }); }} className="min-h-9 min-w-9 rounded-lg border p-2 text-muted-foreground hover:bg-muted" aria-label={`Edit service ${service.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => remove(service.id)} className="min-h-9 min-w-9 rounded-lg border p-2 text-destructive hover:bg-destructive/10" aria-label={`Delete service ${service.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                  <p className="mt-4 text-xl font-bold tracking-tight text-primary">{formatMoney(Number(service.rate || 0), currencyCode)}</p>
                  {service.description && <p className="mt-2 line-clamp-3 text-xs leading-5 text-muted-foreground">{service.description}</p>}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      {editing && <ServiceModal value={editing} onClose={() => { setEditing(null); setError(""); }} onSave={save} error={error} currencyCode={currencyCode} isIndiaWorkspace={isIndiaWorkspace} taxLabel={taxLabel} />}
    </PageShell>
  );
}

function ServiceModal({ value, onClose, onSave, error, currencyCode, isIndiaWorkspace, taxLabel }) {
  const [form, setForm] = useState(value);
  const dialogRef = useDialogA11y(true, onClose);
  const set = (key, nextValue) => setForm((current) => ({ ...current, [key]: nextValue }));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="service-dialog-title" tabIndex={-1} className="max-h-[min(88dvh,700px)] w-full max-w-[480px] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-5 text-card-foreground shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between"><div><h3 id="service-dialog-title" className="text-lg font-bold">{value.id ? "Edit service" : "Add service"}</h3><p className="mt-1 text-xs text-muted-foreground">A saved service can be reused in sales documents.</p></div><button type="button" onClick={onClose} aria-label="Close service form" className="rounded-lg p-2 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 grid gap-3">
          <label className="block text-xs font-semibold text-muted-foreground">Service name<input autoFocus className={inputCls} maxLength={120} value={form.name} onChange={(event) => set("name", event.target.value)} placeholder="e.g. Monthly bookkeeping" /></label>
          <label className="block text-xs font-semibold text-muted-foreground">Rate ({currencyCode})<input type="number" min="0" step="0.01" className={inputCls} value={form.rate} onChange={(event) => set("rate", event.target.value)} placeholder="0.00" /></label>
          <label className="block text-xs font-semibold text-muted-foreground">{taxLabel}{isIndiaWorkspace ? <select className={inputCls} value={form.gstRate} onChange={(event) => set("gstRate", Number(event.target.value))}>{[0, 5, 12, 18, 28].map((rate) => <option key={rate} value={rate}>{rate}%</option>)}</select> : <input type="number" min="0" max="100" step="0.01" className={inputCls} value={form.gstRate} onChange={(event) => set("gstRate", Number(event.target.value))} />}</label>
          <label className="block text-xs font-semibold text-muted-foreground">Description<textarea className={`${inputCls} min-h-[88px]`} maxLength={1000} value={form.description} onChange={(event) => set("description", event.target.value)} placeholder="Describe what this service includes…" /></label>
          {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-xs font-medium text-destructive">{error}</p>}
        </div>
        <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row"><button type="button" onClick={onClose} className={btnGhost}>Cancel</button><button type="button" onClick={() => onSave(form)} className={btnPrimary}>Save service</button></div>
      </div>
    </div>
  );
}
