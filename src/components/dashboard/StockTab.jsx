import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/backendClient";
import { useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, X, Search, RotateCcw, Package, AlertTriangle, Boxes } from "lucide-react";
import { KEYS, loadList, saveList, genId } from "@/lib/stores";
import { inputCls, btnGhost } from "@/lib/ui";
import { btnAccent, Empty } from "@/lib/dashboardData";
import SummaryCard from "@/components/dashboard/SummaryCard";
import { usePaywall } from "@/lib/paywall";
import { useToast } from "@/components/ui/use-toast";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const DEFAULT_LOW = 5;
const UNITS = ["units", "pcs", "kg", "g", "quintal", "ton", "litre", "ml", "metre", "cm", "feet", "inch", "sq ft", "box", "carton", "packet", "bag", "bottle", "dozen", "pair", "set", "roll", "bundle", "hour", "service"];
const blank = { name: "", sku: "", barcode: "", variantOf: "", variantLabel: "", quantity: "", unit: "units", price: "", lowStock: String(DEFAULT_LOW) };

export default function StockTab() {
  const { limits, usage, remaining, openPaywall } = usePaywall();
  const { user } = useAuth();
  const { toast } = useToast();
  const { confirm } = useBrandedDialog();
  const [imageUrls, setImageUrls] = useState({});
  const currencyCode = user?.currency_code || "INR";
  const [items, setItems] = useState(() => loadList(KEYS.stock));
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [q, setQ] = useState("");

  useEffect(() => { saveList(KEYS.stock, items); }, [items]);

  const filtered = useMemo(() => items.filter((p) => `${p.name} ${p.sku || ""} ${p.barcode || ""}`.toLowerCase().includes(q.toLowerCase())), [items, q]);
  const lowCount = items.filter((p) => (Number(p.quantity) || 0) <= (p.lowStock === "" || p.lowStock === null || p.lowStock === undefined ? DEFAULT_LOW : Number(p.lowStock))).length;
  const stockByUnit = new Map();
  items.forEach((product) => {
    const unit = String(product.unit || "units").trim() || "units";
    const quantity = Number(product.quantity);
    if (Number.isFinite(quantity)) stockByUnit.set(unit, (stockByUnit.get(unit) || 0) + quantity);
  });
  const unitTotals = [...stockByUnit.entries()].sort(([a], [b]) => a.localeCompare(b));
  useEffect(() => {
    let active = true;
    Promise.all(items.filter((item) => item.imagePath).map(async (item) => {
      const { data, error } = await supabase.storage.from("product-images").createSignedUrl(item.imagePath, 3600);
      return [item.id, error ? "" : data?.signedUrl || ""];
    })).then((entries) => { if (active) setImageUrls(Object.fromEntries(entries.filter(([, url]) => url))); });
    return () => { active = false; };
  }, [items]);

  const isLow = (p) => (Number(p.quantity) || 0) <= (p.lowStock === "" || p.lowStock === null || p.lowStock === undefined ? DEFAULT_LOW : Number(p.lowStock));

  const remove = async (id) => { const product = items.find((item) => item.id === id); if (!product || !(await confirm("Delete product " + product.name + "? This cannot be undone.", { title: "Delete product?", destructive: true }))) return; setItems((prev) => prev.filter((p) => p.id !== id)); };
  const save = async (entry) => {
    if (!entry.name.trim()) { toast({ title: "Product name required", description: "Enter a product name.", variant: "destructive" }); return; }
    const quantity = Number(entry.quantity);
    const price = Number(entry.price || 0);
    const lowStock = Number(entry.lowStock);
    if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(price) || price < 0 || !Number.isFinite(lowStock) || lowStock < 0) { toast({ title: "Invalid stock values", description: "Quantity, price and low-stock threshold must be valid non-negative numbers.", variant: "destructive" }); return; }
    const normalizeCode = (value) => String(value || "").trim().toLowerCase();
    const duplicate = items.find((item) => item.id !== (editTarget && editTarget.id) && ((normalizeCode(entry.sku) && normalizeCode(item.sku) === normalizeCode(entry.sku)) || (normalizeCode(entry.barcode) && normalizeCode(item.barcode) === normalizeCode(entry.barcode))));
    if (duplicate) { toast({ title: "Duplicate SKU or barcode", description: "This SKU or barcode is already assigned to another product.", variant: "destructive" }); return; }
    if (!editTarget && Number.isFinite(remaining("stock")) && remaining("stock") <= 0) { openPaywall("Stock item limit reached for your current plan."); return; }
    const { imageFile, ...product } = entry;
    let imagePath = product.imagePath || editTarget?.imagePath || "";
    if (imageFile) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(imageFile.type) || imageFile.size > 3 * 1024 * 1024) { toast({ title: "Invalid product image", description: "Choose a JPG, PNG or WebP image no larger than 3 MB.", variant: "destructive" }); return; }
      if (!user?.workspace_id || !user?.id) { toast({ title: "Sign-in required", description: "Sign in again before uploading a product image.", variant: "destructive" }); return; }
      const extension = imageFile.type === "image/png" ? "png" : imageFile.type === "image/webp" ? "webp" : "jpg";
      const path = `${user.workspace_id}/${user.id}/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from("product-images").upload(path, imageFile, { upsert: false, contentType: imageFile.type });
      if (error) { toast({ title: "Image upload failed", description: error.message || "Could not upload the product image.", variant: "destructive" }); return; }
      imagePath = path;
    }
    const saved = { ...product, imagePath, quantity };
    if (editTarget) { setItems((prev) => prev.map((p) => (p.id === editTarget.id ? { ...editTarget, ...saved } : p))); setEditTarget(null); }
    else setItems((prev) => [{ ...saved, id: genId("stk") }, ...prev]);
    setOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E5E7EB] bg-white p-3 text-xs"><div className="flex justify-between"><span className="font-semibold">Stock items used</span><span className="font-bold">{Number(usage.stock ?? items.length)}/{Number(limits.stock ?? 20)}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${Number(usage.stock ?? items.length) / Number(limits.stock ?? 20) >= 1 ? "bg-rose-500" : Number(usage.stock ?? items.length) / Number(limits.stock ?? 20) >= 0.8 ? "bg-amber-500" : "bg-[#1749D8]"}`} style={{ width: `${Math.min(100, Number(usage.stock ?? items.length) / Number(limits.stock ?? 20) * 100)}%` }} /></div>{Number(usage.stock ?? items.length) / Number(limits.stock ?? 20) >= 0.8 && <p className="mt-1 text-amber-600">{Number(usage.stock ?? items.length) >= Number(limits.stock ?? 20) ? "Plan limit reached" : "Usage limit warning"}</p>}</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard label="Total Products" value={String(items.length)} gradient="bg-gradient-to-br from-[#1749D8] to-[#123BB0]" icon={Boxes} badge="SKUs" />
        <div className="min-h-[132px] rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Quantity by unit</p><p className="mt-1 text-sm font-semibold text-slate-800">{unitTotals.length} unit types</p></div><Package className="h-5 w-5 text-slate-500" /></div>
          <div className="mt-3 max-h-16 space-y-1 overflow-y-auto pr-1">
            {unitTotals.length ? unitTotals.slice(0, 8).map(([unit, quantity]) => <div key={unit} className="flex items-center justify-between gap-3 text-xs"><span className="truncate text-slate-500">{unit}</span><span className="shrink-0 font-semibold tabular-nums text-slate-800">{quantity.toLocaleString()}</span></div>) : <p className="text-xs text-slate-400">No quantities recorded</p>}
          </div>
        </div>
        <SummaryCard label="Low Stock Alerts" value={String(lowCount)} gradient={lowCount > 0 ? "bg-gradient-to-br from-[#E11D48] to-[#F43F5E]" : "bg-gradient-to-br from-[#1749D8] to-[#123BB0]"} icon={AlertTriangle} badge={lowCount > 0 ? "restock soon" : "all good"} />
      </div>

      <div className="plivex-hover-lift overflow-hidden rounded-2xl border border-[#E8E7EF] bg-white shadow-[0_1px_2px_rgba(24,24,40,.03),0_8px_24px_rgba(24,24,40,.035)]">
        <div className="flex flex-col gap-3 border-b border-[#E8E7EF] bg-[#FCFBFE] p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative max-w-xs flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className={`${inputCls} pl-9`} />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setQ("")} className="flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-[11px] font-semibold text-slate-500 hover:bg-slate-50"><RotateCcw className="h-3.5 w-3.5" />Reset</button>
            <button onClick={() => { setEditTarget(null); setOpen(true); }} className={btnAccent}><Plus className="h-3.5 w-3.5" />Add product</button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <Empty label="No products in stock yet. Add your first product to enable auto-deduction on invoices." />
        ) : (
          <>
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[640px] text-left text-[12px]">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-4 py-2.5 text-right">Quantity</th>
                  <th className="px-4 py-2.5 text-right">Low-stock at</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filtered.map((p) => {
                  const low = isLow(p);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-4"><div className="flex min-w-0 items-center gap-3">{imageUrls[p.id] ? <img src={imageUrls[p.id]} alt="" className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover" /> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><Package className="h-4 w-4" /></div>}<span className="min-w-0 truncate font-semibold text-slate-900">{p.name}</span></div></td>
                      <td className="px-4 py-3 text-slate-500">{p.sku || "—"}{p.barcode ? <span className="block text-[10px] text-slate-400">{p.barcode}</span> : null}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">{Number(p.quantity) || 0} <span className="font-normal text-slate-400">{p.unit}</span></td>
                      <td className="px-4 py-3 text-right text-slate-500">{p.lowStock === "" || p.lowStock === null || p.lowStock === undefined ? DEFAULT_LOW : Number(p.lowStock)}</td>
                      <td className="px-4 py-3">
                        {low ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-bold uppercase text-rose-700"><AlertTriangle className="h-3 w-3" />Low Stock Alert</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-700">In stock</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button onClick={() => { setEditTarget(p); setOpen(true); }} className="rounded-lg border border-[#E5E7EB] p-1.5 text-slate-500 hover:bg-slate-50" aria-label="Edit product"><Pencil className="h-3.5 w-3.5" /></button>
                          <button onClick={() => remove(p.id)} className="rounded-lg border border-[#E5E7EB] p-1.5 text-red-500 hover:bg-red-50" aria-label="Delete product"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="space-y-2.5 p-3 xl:hidden">
            {filtered.map((product) => {
              const low = isLow(product);
              return <article key={product.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">{imageUrls[product.id] ? <img src={imageUrls[product.id]} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover" /> : <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><Package className="h-5 w-5" /></div>}<div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{product.name}</p><p className="mt-0.5 truncate text-xs text-slate-500">{product.sku || "No SKU"}{product.barcode ? " · " + product.barcode : ""}</p></div></div>
                  <span className={low ? "shrink-0 rounded-full bg-rose-100 px-2 py-1 text-[9px] font-bold text-rose-700" : "shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-bold text-emerald-700"}>{low ? "Low stock" : "In stock"}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5">
                  <div><p className="text-[9px] font-semibold uppercase text-slate-400">Quantity</p><p className="mt-0.5 text-[12px] font-bold text-slate-800">{Number(product.quantity) || 0} {product.unit}</p></div>
                  <div><p className="text-[9px] font-semibold uppercase text-slate-400">Low-stock threshold</p><p className="mt-0.5 text-[12px] font-bold text-slate-800">{product.lowStock === "" || product.lowStock == null ? DEFAULT_LOW : Number(product.lowStock)}</p></div>
                </div>
                <div className="mt-3 flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button type="button" onClick={() => { setEditTarget(product); setOpen(true); }} className="min-h-9 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700">Edit</button>
                  <button type="button" onClick={() => remove(product.id)} className="min-h-9 rounded-lg border border-rose-100 px-3 text-[11px] font-semibold text-rose-700">Delete</button>
                </div>
              </article>;
            })}
          </div>
          </>
        )}
      </div>

      {open && (
        <ProductModal
          value={editTarget ? { ...blank, ...editTarget, quantity: String(editTarget.quantity ?? ""), lowStock: String(editTarget.lowStock ?? DEFAULT_LOW) } : blank}
          isEdit={Boolean(editTarget)}
          onClose={() => { setOpen(false); setEditTarget(null); }}
          items={items}
          currencyCode={currencyCode}
          imageUrl={editTarget ? imageUrls[editTarget.id] : ""}
          onSave={save}
        />
      )}
    </div>
  );
}

function ProductModal({ value, isEdit, items = [], currencyCode = "INR", imageUrl = "", onClose, onSave }) {
  const [form, setForm] = useState(value);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(imageUrl);
  useEffect(() => {
    if (!imageFile) { setImagePreview(imageUrl); return undefined; }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile, imageUrl]);
  const [customUnit, setCustomUnit] = useState(() => Boolean(value.unit) && !UNITS.includes(value.unit));
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const isCustomUnit = customUnit;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="stock-product-modal-title" className="flex max-h-[calc(100dvh-2rem)] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl border border-[#E8E7EF] bg-white shadow-[0_24px_72px_rgba(15,23,42,.18)]" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-slate-100 bg-gradient-to-r from-white to-[#FAF9FF] px-5 py-4"><h3 id="stock-product-modal-title" className="text-lg font-bold text-slate-900">{isEdit ? "Edit product" : "Add product"}</h3><button type="button" onClick={onClose} aria-label="Close product form" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4"><div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-[12px] font-semibold text-slate-500 sm:col-span-2">Product name<input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Product name" /></label><div className="sm:col-span-2"><label className="block text-[12px] font-semibold text-slate-500">Product image<input className="mt-2 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold file:text-slate-700" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setImageFile(e.target.files?.[0] || null)} /></label><p className="mt-1 text-[11px] text-slate-400">JPG, PNG or WebP · maximum 3 MB</p>{imagePreview && <img src={imagePreview} alt="Product preview" className="mt-3 h-24 w-24 rounded-xl border border-slate-200 object-cover" />}</div>
          <label className="block text-[12px] font-semibold text-slate-500">SKU<input className={inputCls} value={form.sku} onChange={(e) => set("sku", e.target.value)} placeholder="SKU-001" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Barcode<input className={inputCls} value={form.barcode || ""} onChange={(e) => set("barcode", e.target.value)} placeholder="EAN / UPC / internal barcode" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Variant of<select className={inputCls} value={form.variantOf || ""} onChange={(e) => set("variantOf", e.target.value)}><option value="">Base product</option>{items.filter((item) => item.id !== form.id && !item.variantOf).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="block text-[12px] font-semibold text-slate-500">Variant label<input className={inputCls} value={form.variantLabel || ""} onChange={(e) => set("variantLabel", e.target.value)} placeholder="e.g. Red · Large" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Unit
            <select className={inputCls} value={isCustomUnit ? "__custom" : form.unit} onChange={(e) => { if (e.target.value === "__custom") set("unit", ""); else set("unit", e.target.value); setCustomUnit(e.target.value === "__custom"); }}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              <option value="__custom">Other (type your own)…</option>
            </select>
            {isCustomUnit && <input className={inputCls} value={form.unit} onChange={(e) => set("unit", e.target.value)} placeholder="Type unit, e.g. tray" autoFocus />}
          </label>
          <label className="block text-[12px] font-semibold text-slate-500">Quantity<input type="number" min="0" step="any" className={inputCls} value={form.quantity} onChange={(e) => set("quantity", e.target.value)} placeholder="0" /></label>
          <label className="block text-[12px] font-semibold text-slate-500">Low-stock at<input type="number" min="0" step="any" className={inputCls} value={form.lowStock} onChange={(e) => set("lowStock", e.target.value)} placeholder={String(DEFAULT_LOW)} /></label>
          <label className="block text-[12px] font-semibold text-slate-500 sm:col-span-2">Price ({currencyCode})<input type="number" min="0" step="any" className={inputCls} value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="0" /></label>
        </div></div>
        <div className="sticky bottom-0 z-10 flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><button type="button" onClick={onClose} className={btnGhost}>Cancel</button><button type="button" onClick={() => onSave({ ...form, imageFile })} className={btnAccent}>Save product</button></div>
      </div>
    </div>
  );
}
