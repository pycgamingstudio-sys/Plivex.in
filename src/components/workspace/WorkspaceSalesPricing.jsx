import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import { Plus, Trash2, RefreshCw, Tag, Layers3, Percent } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const primary = "rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const newTier = () => ({ stock_id: "", minimum_quantity: "1", unit_price: "0" });
const newBundleLine = () => ({ stock_id: "", quantity: "1" });

export default function WorkspaceSalesPricing({ workspaceId, currency, clients = [], stockItems = [], canManage = false, isAdmin = false }) {
  const [lists, setLists] = useState([]);
  const [bundles, setBundles] = useState([]);
  const [policy, setPolicy] = useState({ minimum_margin_percent: "0", max_discount_percent: "100", require_approval_below_margin: false });
  const [listForm, setListForm] = useState({ name: "", client_id: "", priority: "0", valid_from: new Date().toISOString().slice(0, 10), valid_until: "" });
  const [tiers, setTiers] = useState([newTier()]);
  const [discountForm, setDiscountForm] = useState({ price_list_id: "", stock_id: "", discount_type: "percent", discount_value: "5", minimum_quantity: "1", valid_from: new Date().toISOString().slice(0, 10), valid_until: "" });
  const [bundleForm, setBundleForm] = useState({ name: "", client_id: "", bundle_price: "0", valid_from: new Date().toISOString().slice(0, 10), valid_until: "" });
  const [bundleLines, setBundleLines] = useState([newBundleLine(), newBundleLine()]);
  const [preview, setPreview] = useState({ client_id: "", stock_id: "", quantity: "1" });
  const [previewResult, setPreviewResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!workspaceId || !canManage) return;
    setLoading(true);
    try {
      const [priceResult, bundleResult] = await Promise.all([
        supabase.rpc("main_workspace_list_sales_price_lists", { p_workspace_id: workspaceId }),
        supabase.rpc("main_workspace_list_sales_bundles", { p_workspace_id: workspaceId }),
      ]);
      if (priceResult.error) throw priceResult.error;
      if (bundleResult.error) throw bundleResult.error;
      if (priceResult.data?.ok === false) throw new Error(priceResult.data.reason || "Price lists could not be loaded.");
      if (bundleResult.data?.ok === false) throw new Error(bundleResult.data.reason || "Bundles could not be loaded.");
      setLists(priceResult.data?.price_lists || []);
      setBundles(bundleResult.data?.bundles || []);
      if (priceResult.data?.policy) {
        setPolicy({
          minimum_margin_percent: String(priceResult.data.policy.minimum_margin_percent ?? 0),
          max_discount_percent: String(priceResult.data.policy.max_discount_percent ?? 100),
          require_approval_below_margin: Boolean(priceResult.data.policy.require_approval_below_margin),
        });
      }
    } catch (failure) {
      setError(failure.message || "Pricing data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId, canManage]);

  useEffect(() => { load(); }, [load]);

  const call = async (name, args, success) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: rpcError } = await supabase.rpc(name, args);
      if (rpcError) throw rpcError;
      if (data?.ok === false) throw new Error(data.reason || "Pricing request was rejected.");
      setNotice(success);
      await load();
      return data;
    } catch (failure) {
      setError(failure.message || "Pricing request failed.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const createList = async (event) => {
    event.preventDefault();
    const validTiers = tiers.filter(row => row.stock_id && Number(row.minimum_quantity) > 0 && Number(row.unit_price) >= 0);
    if (!validTiers.length) { setError("Add at least one valid product tier."); return; }
    const result = await call("main_workspace_create_sales_price_list", {
      p_workspace_id: workspaceId, p_name: listForm.name, p_client_id: listForm.client_id || null,
      p_currency_code: currency, p_valid_from: listForm.valid_from, p_valid_until: listForm.valid_until || null,
      p_priority: Number(listForm.priority || 0),
      p_tiers: validTiers.map(row => ({ stock_id: row.stock_id, minimum_quantity: row.minimum_quantity, unit_price: row.unit_price })),
    }, "Customer price list saved.");
    if (result) { setListForm(v => ({ ...v, name: "" })); setTiers([newTier()]); }
  };

  const createDiscount = async (event) => {
    event.preventDefault();
    if (!discountForm.price_list_id) { setError("Choose a price list for this discount."); return; }
    await call("main_workspace_create_sales_price_discount", {
      p_workspace_id: workspaceId, p_price_list_id: discountForm.price_list_id,
      p_stock_id: discountForm.stock_id || null, p_discount_type: discountForm.discount_type,
      p_discount_value: discountForm.discount_value, p_minimum_quantity: discountForm.minimum_quantity,
      p_valid_from: discountForm.valid_from, p_valid_until: discountForm.valid_until || null,
    }, "Discount rule saved.");
  };

  const createBundle = async (event) => {
    event.preventDefault();
    const validLines = bundleLines.filter(row => row.stock_id && Number(row.quantity) > 0);
    if (validLines.length < 2) { setError("A bundle needs at least two different stock items."); return; }
    await call("main_workspace_create_sales_bundle", {
      p_workspace_id: workspaceId, p_name: bundleForm.name, p_client_id: bundleForm.client_id || null,
      p_currency_code: currency, p_bundle_price: bundleForm.bundle_price,
      p_valid_from: bundleForm.valid_from, p_valid_until: bundleForm.valid_until || null,
      p_items: validLines.map(row => ({ stock_id: row.stock_id, quantity: row.quantity })),
    }, "Product bundle saved.");
  };

  const savePolicy = async (event) => {
    event.preventDefault();
    await call("main_workspace_set_sales_pricing_policy", {
      p_workspace_id: workspaceId, p_minimum_margin_percent: policy.minimum_margin_percent,
      p_max_discount_percent: policy.max_discount_percent,
      p_require_approval_below_margin: policy.require_approval_below_margin,
    }, "Pricing approval policy saved.");
  };

  const resolvePrice = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setPreviewResult(null);
    try {
      const { data, error: rpcError } = await supabase.rpc("main_workspace_resolve_sales_price", {
        p_workspace_id: workspaceId, p_client_id: preview.client_id || null,
        p_stock_id: preview.stock_id, p_quantity: preview.quantity,
      });
      if (rpcError) throw rpcError;
      if (data?.ok === false) throw new Error(data.reason || "No matching price was found.");
      setPreviewResult(data);
    } catch (failure) { setError(failure.message || "Price could not be resolved."); }
    finally { setBusy(false); }
  };

  if (!canManage || !workspaceId) return null;
  return (
    <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><div className="flex items-center gap-2"><Tag className="h-5 w-5 text-slate-700" /><h2 className="font-semibold">Customer pricing & bundles</h2></div>
          <p className="mt-1 text-xs text-slate-500">Workspace-currency price lists, quantity tiers, discount rules and bundle offers. Prices are commercial inputs before tax.</p></div>
        <button type="button" className={secondary} disabled={loading || busy} onClick={load}><RefreshCw className="mr-1 inline h-3.5 w-3.5" />Refresh</button>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <form onSubmit={createList} className="space-y-3 rounded-xl border p-3">
          <h3 className="text-sm font-semibold">Create customer price list</h3>
          <input className={field} required maxLength={120} placeholder="Price list name" value={listForm.name} onChange={e => setListForm(v => ({ ...v, name: e.target.value }))} />
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={field} value={listForm.client_id} onChange={e => setListForm(v => ({ ...v, client_id: e.target.value }))}><option value="">All customers</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}</select>
            <input className={field} type="number" min="-1000" max="1000" step="1" aria-label="Price list priority" value={listForm.priority} onChange={e => setListForm(v => ({ ...v, priority: e.target.value }))} />
            <input className={field} type="date" required aria-label="Price list valid from" value={listForm.valid_from} onChange={e => setListForm(v => ({ ...v, valid_from: e.target.value }))} />
            <input className={field} type="date" aria-label="Price list valid until" value={listForm.valid_until} onChange={e => setListForm(v => ({ ...v, valid_until: e.target.value }))} />
          </div>
          <div className="space-y-2">{tiers.map((row, index) => <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1.5fr)_0.7fr_0.8fr_auto]">
            <select className={field} required aria-label={"Tier product " + (index + 1)} value={row.stock_id} onChange={e => setTiers(v => v.map((item, i) => i === index ? { ...item, stock_id: e.target.value } : item))}><option value="">Choose product</option>{stockItems.map(stock => <option key={stock.id} value={stock.id}>{stock.name}</option>)}</select>
            <input className={field} type="number" min="0.0001" step="0.0001" required aria-label="Minimum tier quantity" value={row.minimum_quantity} onChange={e => setTiers(v => v.map((item, i) => i === index ? { ...item, minimum_quantity: e.target.value } : item))} />
            <input className={field} type="number" min="0" step="0.0001" required aria-label="Tier unit price" value={row.unit_price} onChange={e => setTiers(v => v.map((item, i) => i === index ? { ...item, unit_price: e.target.value } : item))} />
            <button type="button" className={secondary} aria-label="Remove price tier" disabled={tiers.length === 1} onClick={() => setTiers(v => v.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></button>
          </div>)}</div>
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-slate-500">Currency: {currency || "Workspace currency required"}</span><button type="button" className={secondary} onClick={() => setTiers(v => [...v, newTier()])}><Plus className="mr-1 inline h-3.5 w-3.5" />Add quantity tier</button></div>
          <button className={primary} disabled={busy || !currency}>Save price list</button>
        </form>

        <form onSubmit={createDiscount} className="space-y-3 rounded-xl border p-3">
          <h3 className="text-sm font-semibold">Add discount rule</h3>
          <select className={field} required value={discountForm.price_list_id} onChange={e => setDiscountForm(v => ({ ...v, price_list_id: e.target.value }))}><option value="">Choose price list</option>{lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select>
          <select className={field} value={discountForm.stock_id} onChange={e => setDiscountForm(v => ({ ...v, stock_id: e.target.value }))}><option value="">All products in this list</option>{stockItems.map(stock => <option key={stock.id} value={stock.id}>{stock.name}</option>)}</select>
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={field} value={discountForm.discount_type} onChange={e => setDiscountForm(v => ({ ...v, discount_type: e.target.value }))}><option value="percent">Percentage</option><option value="fixed">Fixed amount per unit</option></select>
            <input className={field} type="number" min="0.0001" max={discountForm.discount_type === "percent" ? 100 : undefined} step="0.0001" required aria-label="Discount value" value={discountForm.discount_value} onChange={e => setDiscountForm(v => ({ ...v, discount_value: e.target.value }))} />
            <input className={field} type="number" min="0.0001" step="0.0001" required aria-label="Discount minimum quantity" value={discountForm.minimum_quantity} onChange={e => setDiscountForm(v => ({ ...v, minimum_quantity: e.target.value }))} />
            <input className={field} type="date" required aria-label="Discount valid from" value={discountForm.valid_from} onChange={e => setDiscountForm(v => ({ ...v, valid_from: e.target.value }))} />
            <input className={field} type="date" aria-label="Discount valid until" value={discountForm.valid_until} onChange={e => setDiscountForm(v => ({ ...v, valid_until: e.target.value }))} />
          </div>
          <button className={primary} disabled={busy || !lists.length}>Save discount rule</button>
          <div className="space-y-2 border-t pt-3">{lists.map(list => (list.discounts || []).map(discount => <p key={discount.id} className="text-xs text-slate-600">{list.name} · {discount.stock_id ? stockItems.find(x => x.id === discount.stock_id)?.name || "Product" : "All products"} · {discount.discount_value}{discount.discount_type === "percent" ? "%" : " " + currency} off from quantity {discount.minimum_quantity}</p>))}</div>
        </form>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <form onSubmit={createBundle} className="space-y-3 rounded-xl border p-3">
          <div className="flex items-center gap-2"><Layers3 className="h-4 w-4" /><h3 className="text-sm font-semibold">Create product bundle</h3></div>
          <input className={field} required maxLength={160} placeholder="Bundle name" value={bundleForm.name} onChange={e => setBundleForm(v => ({ ...v, name: e.target.value }))} />
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={field} value={bundleForm.client_id} onChange={e => setBundleForm(v => ({ ...v, client_id: e.target.value }))}><option value="">All customers</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}</select>
            <input className={field} type="number" min="0" step="0.0001" required aria-label="Bundle price" value={bundleForm.bundle_price} onChange={e => setBundleForm(v => ({ ...v, bundle_price: e.target.value }))} />
            <input className={field} type="date" required aria-label="Bundle valid from" value={bundleForm.valid_from} onChange={e => setBundleForm(v => ({ ...v, valid_from: e.target.value }))} />
            <input className={field} type="date" aria-label="Bundle valid until" value={bundleForm.valid_until} onChange={e => setBundleForm(v => ({ ...v, valid_until: e.target.value }))} />
          </div>
          {bundleLines.map((line, index) => <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_0.7fr_auto]">
            <select className={field} required aria-label={"Bundle item " + (index + 1)} value={line.stock_id} onChange={e => setBundleLines(v => v.map((item, i) => i === index ? { ...item, stock_id: e.target.value } : item))}><option value="">Choose product</option>{stockItems.map(stock => <option key={stock.id} value={stock.id}>{stock.name}</option>)}</select>
            <input className={field} type="number" min="0.0001" step="0.0001" required aria-label="Bundle item quantity" value={line.quantity} onChange={e => setBundleLines(v => v.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} />
            <button type="button" className={secondary} disabled={bundleLines.length <= 2} aria-label="Remove bundle item" onClick={() => setBundleLines(v => v.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></button>
          </div>)}
          <div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => setBundleLines(v => [...v, newBundleLine()])}><Plus className="mr-1 inline h-3.5 w-3.5" />Add product</button><button className={primary} disabled={busy || !currency}>Save bundle</button></div>
          <div className="space-y-2 border-t pt-3">{bundles.map(bundle => <p key={bundle.id} className="text-xs text-slate-600">{bundle.name} · {bundle.currency_code} {bundle.bundle_price} · {(bundle.items || []).length} products</p>)}</div>
        </form>

        <div className="space-y-3 rounded-xl border p-3">
          <div className="flex items-center gap-2"><Percent className="h-4 w-4" /><h3 className="text-sm font-semibold">Margin & approval policy</h3></div>
          <form onSubmit={savePolicy} className="space-y-2">
            <label className="block text-xs text-slate-600">Minimum margin %<input className={field} type="number" min="0" max="100" step="0.01" value={policy.minimum_margin_percent} onChange={e => setPolicy(v => ({ ...v, minimum_margin_percent: e.target.value }))} /></label>
            <label className="block text-xs text-slate-600">Maximum automatic discount %<input className={field} type="number" min="0" max="100" step="0.01" value={policy.max_discount_percent} onChange={e => setPolicy(v => ({ ...v, max_discount_percent: e.target.value }))} /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={policy.require_approval_below_margin} onChange={e => setPolicy(v => ({ ...v, require_approval_below_margin: e.target.checked }))} />Require approval below minimum margin</label>
            <button className={primary} disabled={busy || !isAdmin}>Save policy (admin only)</button>
          </form>
          <form onSubmit={resolvePrice} className="space-y-2 border-t pt-3">
            <h4 className="text-xs font-semibold">Resolve an effective customer price</h4>
            <select className={field} value={preview.client_id} onChange={e => setPreview(v => ({ ...v, client_id: e.target.value }))}><option value="">General customer</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}</select>
            <select className={field} required value={preview.stock_id} onChange={e => setPreview(v => ({ ...v, stock_id: e.target.value }))}><option value="">Choose product</option>{stockItems.map(stock => <option key={stock.id} value={stock.id}>{stock.name}</option>)}</select>
            <input className={field} type="number" min="0.0001" step="0.0001" required aria-label="Preview quantity" value={preview.quantity} onChange={e => setPreview(v => ({ ...v, quantity: e.target.value }))} />
            <button className={secondary} disabled={busy || !preview.stock_id}>Preview resolved price</button>
          </form>
          {previewResult && <div className="rounded-lg bg-slate-50 p-3 text-xs">
            <p className="font-semibold">{previewResult.currency_code} {Number(previewResult.unit_price).toFixed(4)} per unit</p>
            <p className="mt-1 text-slate-600">List: {previewResult.price_list_name} · Base {previewResult.base_unit_price} · Discount {previewResult.discount_amount}</p>
            <p className="text-slate-600">Margin {previewResult.margin_percent == null ? "—" : Number(previewResult.margin_percent).toFixed(2) + "%"} · Approval {previewResult.requires_approval ? "Required" : "Not required"}</p>
          </div>}
        </div>
      </div>

      <div className="space-y-2 border-t pt-3">
        <h3 className="text-sm font-semibold">Saved price lists</h3>
        {lists.map(list => <article key={list.id} className="rounded-lg border p-3 text-xs">
          <div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{list.name} · {list.currency_code}</p><p className="text-slate-500">{list.client_id ? clients.find(x => x.id === list.client_id)?.name || "Customer-specific" : "General list"} · Priority {list.priority}</p></div>
          <div className="mt-2 flex flex-wrap gap-2">{(list.tiers || []).map((tier, index) => <span key={index} className="rounded-md bg-slate-50 px-2 py-1">{stockItems.find(x => x.id === tier.stock_id)?.name || "Product"} · Qty {tier.minimum_quantity}+ · {list.currency_code} {tier.unit_price}</span>)}</div>
        </article>)}
        {!lists.length && <p className="text-xs text-slate-500">No customer price lists saved yet.</p>}
      </div>
      {(error || notice) && <p role={error ? "alert" : "status"} className={"rounded-lg p-3 text-xs " + (error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800")}>{error || notice}</p>}
    </section>
  );
}
