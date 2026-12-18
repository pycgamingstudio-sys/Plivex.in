import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/api/backendClient";
import WorkspaceInventoryApiAccess from "@/components/workspace/WorkspaceInventoryApiAccess";
import { CheckCircle2, FileCheck2, GitCompareArrows, RefreshCw } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function WorkspaceProcurementGovernance({ user }) {
  const workspaceId = user?.workspace_id;
  const canReview = ["admin", "manager"].includes(user?.role);
  const canCreate = ["admin", "manager", "accountant"].includes(user?.role);
  const [data, setData] = useState({ quotes: [], purchase_orders: [], bills: [] });
  const [suppliers, setSuppliers] = useState([]);
  const [stock, setStock] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [quote, setQuote] = useState({ supplierId: "", reference: "", currency: "INR", validUntil: "", leadTime: "", stockId: "", quantity: "1", price: "", tax: "0", terms: "" });
  const [bill, setBill] = useState({ orderId: "", reference: "", date: new Date().toISOString().slice(0, 10), currency: "INR", total: "", tolerance: "0.01" });
  const [revisionOrder, setRevisionOrder] = useState(null);
  const [revisionItems, setRevisionItems] = useState([]);
  const [approvalPolicy, setApprovalPolicy] = useState({ require_approval: true, threshold_amount: "" });
  const [currencyCode, setCurrencyCode] = useState("INR");

  const load = useCallback(async () => {
    if (!workspaceId) return;
    const [comparison, directory, inventory, settings, policy] = await Promise.all([
      supabase.rpc("main_workspace_list_procurement_comparison", { p_workspace_id: workspaceId }),
      supabase.functions.invoke("workspace-supplier-portal", { body: { action: "purchase.directory" } }),
      supabase.from("stock").select("id,name,sku").eq("workspace_id", workspaceId).order("name").limit(1000),
      supabase.from("workspace_settings").select("currency_code").eq("workspace_id", workspaceId).maybeSingle(),
      supabase.rpc("main_workspace_get_procurement_approval_policy", { p_workspace_id: workspaceId }),
    ]);
    if (comparison.error) throw comparison.error;
    if (comparison.data?.ok !== true) throw new Error(comparison.data?.reason || "Procurement register unavailable.");
    if (directory.error) throw directory.error;
    if (directory.data?.ok !== true) throw new Error(directory.data?.error || "Supplier directory unavailable.");
    if (inventory.error) throw inventory.error;
    setData({ quotes: comparison.data.quotes || [], purchase_orders: comparison.data.purchase_orders || [], bills: comparison.data.bills || [] });
    setSuppliers(directory.data.suppliers || []);
    setStock(inventory.data || []);
    if (policy.error) throw policy.error;
    if (policy.data?.ok !== true) throw new Error(policy.data?.reason || "Approval policy unavailable.");
    setApprovalPolicy({ require_approval: policy.data.require_approval !== false, threshold_amount: policy.data.threshold_amount == null ? "" : String(policy.data.threshold_amount) });
    if (settings.data?.currency_code) {
      setCurrencyCode(settings.data.currency_code);
      setQuote((v) => ({ ...v, currency: v.currency === "INR" ? settings.data.currency_code : v.currency }));
      setBill((v) => ({ ...v, currency: v.currency === "INR" ? settings.data.currency_code : v.currency }));
    }
  }, [workspaceId]);

  useEffect(() => { load().catch((e) => setError(e.message || "Could not load procurement governance.")); }, [load]);

  const act = async (fn, message) => {
    setBusy(true); setError(""); setNotice("");
    try { await fn(); setNotice(message); await load(); }
    catch (e) { setError(e.message || "The procurement action failed."); }
    finally { setBusy(false); }
  };

  const saveApprovalPolicy = () => act(async () => {
    const threshold = approvalPolicy.threshold_amount.trim() === "" ? null : Number(approvalPolicy.threshold_amount);
    if (threshold !== null && (!Number.isFinite(threshold) || threshold < 0)) throw new Error("Enter a valid non-negative approval threshold.");
    const { data: result, error } = await supabase.rpc("main_workspace_set_procurement_approval_policy", {
      p_workspace_id: workspaceId, p_require_approval: approvalPolicy.require_approval,
      p_threshold_amount: threshold,
    });
    if (error) throw error;
    if (result?.ok !== true) throw new Error(result?.reason || "Approval policy could not be saved.");
  }, "Procurement approval policy saved. Open POs were recalculated against the new threshold.");

  const review = (order, decision) => act(async () => {
    const { data: result, error } = await supabase.rpc("main_workspace_review_purchase_order", {
      p_workspace_id: workspaceId, p_purchase_order_id: order.id, p_decision: decision,
      p_note: decision === "approved" ? "Approved after purchase review." : "Returned for revision or rejected by reviewer.",
    });
    if (error) throw error;
    if (result?.ok !== true) throw new Error(result?.reason || "Purchase order review failed.");
  }, decision === "approved" ? "Purchase order approved. Its line snapshot is now locked for receiving." : decision === "rejected" ? "Purchase order rejected." : "Purchase order returned for revision.");

  const startRevision = (order) => {
    setRevisionOrder(order);
    setRevisionItems((order.items || []).map((item) => ({ stock_id: item.stock_id, quantity_ordered: String(item.quantity_ordered), unit_cost: String(item.unit_cost) })));
  };

  const submitRevision = (event) => {
    event.preventDefault();
    act(async () => {
      if (!revisionOrder || !revisionItems.length || revisionItems.some((item) => !Number.isFinite(Number(item.quantity_ordered))
        || Number(item.quantity_ordered) <= 0 || !Number.isFinite(Number(item.unit_cost)) || Number(item.unit_cost) < 0)) {
        throw new Error("Every revised purchase line needs a valid quantity and unit cost.");
      }
      const { data: result, error } = await supabase.rpc("main_workspace_revise_purchase_order", {
        p_workspace_id: workspaceId, p_purchase_order_id: revisionOrder.id,
        p_expected_revision: revisionOrder.approval_revision,
        p_items: revisionItems.map((item) => ({ stock_id: item.stock_id, quantity_ordered: Number(item.quantity_ordered), unit_cost: Number(item.unit_cost) })),
      });
      if (error) throw error;
      if (result?.ok !== true) throw new Error(result?.reason || "Purchase order revision failed.");
      setRevisionOrder(null); setRevisionItems([]);
    }, "Revised purchase order submitted for fresh approval.");
  };

  const createQuote = (event) => {
    event.preventDefault();
    act(async () => {
      if (!quote.supplierId || !quote.stockId || !quote.reference.trim()) throw new Error("Choose an approved supplier and stock item, and enter a quote reference.");
      const { data: result, error } = await supabase.rpc("main_workspace_create_supplier_quote", {
        p_workspace_id: workspaceId, p_supplier_id: quote.supplierId, p_quote_reference: quote.reference.trim(),
        p_currency_code: quote.currency, p_valid_until: quote.validUntil || null,
        p_lead_time_days: quote.leadTime === "" ? null : Number(quote.leadTime),
        p_payment_terms: quote.terms || null, p_notes: null,
        p_items: [{ stock_id: quote.stockId, quantity: Number(quote.quantity), unit_price: Number(quote.price), tax_rate: Number(quote.tax) }],
      });
      if (error) throw error;
      if (result?.ok !== true) throw new Error(result?.reason || "Supplier quote could not be saved.");
      setQuote((v) => ({ ...v, reference: "", price: "", validUntil: "", leadTime: "" }));
    }, "Supplier quotation saved for comparison.");
  };

  const setQuoteStatus = (item, status) => act(async () => {
    const { data: result, error } = await supabase.rpc("main_workspace_set_supplier_quote_status", {
      p_workspace_id: workspaceId, p_quote_id: item.id, p_status: status,
    });
    if (error) throw error;
    if (result?.ok !== true) throw new Error(result?.reason || "Quote decision failed.");
  }, "Supplier quote marked " + status + ".");

  const matchBill = (event) => {
    event.preventDefault();
    act(async () => {
      if (!bill.orderId || !bill.reference.trim() || !Number.isFinite(Number(bill.total)) || Number(bill.total) < 0) throw new Error("Choose an approved purchase order and enter a valid supplier bill.");
      const { data: result, error } = await supabase.rpc("main_workspace_match_supplier_bill", {
        p_workspace_id: workspaceId, p_purchase_order_id: bill.orderId, p_bill_reference: bill.reference.trim(),
        p_bill_date: bill.date, p_currency_code: bill.currency, p_declared_total: Number(bill.total),
        p_tolerance: Number(bill.tolerance),
      });
      if (error) throw error;
      if (result?.ok !== true) throw new Error(result?.reason || "Supplier bill could not be matched.");
      setNotice(result.match_status === "matched" ? "Three-way match passed: PO, received goods and supplier bill agree within tolerance." : "Bill recorded with a variance. Review the exception before accounting settlement.");
      setBill((v) => ({ ...v, reference: "", total: "" }));
    }, "Supplier bill comparison recorded.");
  };

  if (!["admin", "manager", "accountant"].includes(user?.role)) return null;
  const pending = data.purchase_orders.filter((order) => order.approval_status === "pending" || order.approval_status === "revision_requested");
  const money = (value, currency) => {
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "USD", maximumFractionDigits: 2 }).format(Number(value || 0)); }
    catch { return Number(value || 0).toFixed(2) + " " + (currency || ""); }
  };

  return <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-2"><GitCompareArrows className="h-5 w-5 text-blue-700"/><div>
        <h3 className="text-base font-bold text-slate-900">Procurement control centre</h3>
        <p className="text-xs text-slate-500">Purchase approvals, supplier quote comparison and PO–receipt–bill matching.</p>
      </div></div>
      <button type="button" className={secondary} disabled={busy} onClick={() => load().catch((e) => setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}

    {user?.role === "admin" && <div className="rounded-xl border border-blue-100 bg-blue-50/30 p-4">
      <div><h4 className="text-sm font-bold text-slate-900">Fast-lane approval policy</h4><p className="text-xs text-slate-500">Set a workspace-currency threshold. Orders at or below it can be received without manual approval; higher-value orders stay in the manager queue.</p></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_220px_auto] sm:items-end">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={approvalPolicy.require_approval} onChange={(e) => setApprovalPolicy((v) => ({ ...v, require_approval: e.target.checked }))}/>Require approval above threshold</label>
        <label className="text-xs font-semibold text-slate-600">Threshold amount ({currencyCode})<input type="number" min="0" step="0.01" className={field+" mt-1"} value={approvalPolicy.threshold_amount} onChange={(e) => setApprovalPolicy((v) => ({ ...v, threshold_amount: e.target.value }))} placeholder="Blank = all orders require approval"/></label>
        <button type="button" className={primary} disabled={busy} onClick={saveApprovalPolicy}>Save policy</button>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">Threshold uses the Main Workspace currency. Set approval off to fast-track every new order. Admin-only setting.</p>
    </div>}

    <div className="rounded-xl border border-slate-200">
      <div className="border-b border-slate-100 px-4 py-3"><div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-blue-700"/><h4 className="text-sm font-bold text-slate-900">Purchase order approval queue</h4><span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{pending.length} pending</span></div><p className="mt-1 text-xs text-slate-500">Receiving is blocked until a manager or admin approves the order.</p></div>
      {!pending.length ? <p className="p-4 text-xs text-slate-500">No purchase orders waiting for approval.</p> : <div className="divide-y divide-slate-100">{pending.map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div><p className="text-sm font-semibold text-slate-900">{order.supplier_name} · {money(order.total, order.currency_code || currencyCode)}</p><p className="text-[11px] text-slate-500">PO {order.id.slice(0, 8)} · Revision {order.approval_revision} · {new Date(order.created_at).toLocaleDateString()}</p></div>
        {canReview && <div className="flex flex-wrap gap-2">{order.approval_status === "revision_requested" && <button type="button" className={secondary} disabled={busy} onClick={() => startRevision(order)}>Revise & resubmit</button>}<button type="button" className={secondary} disabled={busy} onClick={() => review(order, "revision_requested")}>Request revision</button><button type="button" className={primary} disabled={busy} onClick={() => review(order, "approved")}>Approve</button><button type="button" className={secondary} disabled={busy} onClick={() => review(order, "rejected")}>Reject</button></div>}
      </div>)}</div>}
    </div>

    {revisionOrder && <form onSubmit={submitRevision} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-bold text-slate-900">Revise purchase order</h4><p className="text-xs text-slate-500">PO {revisionOrder.id.slice(0, 8)} · Revision {revisionOrder.approval_revision} will advance after submission.</p></div><button type="button" className={secondary} onClick={() => setRevisionOrder(null)}>Cancel</button></div>
      {revisionItems.map((item, index) => <div key={item.stock_id} className="grid grid-cols-[1fr_110px_130px] gap-2"><span className="self-center text-xs font-semibold text-slate-700">{stock.find((row) => row.id === item.stock_id)?.name || "Stock item"}</span><input aria-label="Revised quantity" type="number" min="0.0001" step="0.0001" className={field} value={item.quantity_ordered} onChange={(e) => setRevisionItems((rows) => rows.map((row, i) => i === index ? { ...row, quantity_ordered: e.target.value } : row))}/><input aria-label="Revised unit cost" type="number" min="0" step="0.0001" className={field} value={item.unit_cost} onChange={(e) => setRevisionItems((rows) => rows.map((row, i) => i === index ? { ...row, unit_cost: e.target.value } : row))}/></div>)}
      <button className={primary} disabled={busy}>Submit revised order for approval</button>
    </form>}

    {canCreate && <div className="grid gap-4 lg:grid-cols-2">
      <form onSubmit={createQuote} className="space-y-3 rounded-xl border border-slate-200 p-4">
        <div><h4 className="text-sm font-bold text-slate-900">Add supplier quotation</h4><p className="text-xs text-slate-500">Capture comparable item pricing, tax, lead time and payment terms.</p></div>
        <select required className={field} value={quote.supplierId} onChange={(e) => setQuote({ ...quote, supplierId: e.target.value })}><option value="">Approved supplier</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplier_name}</option>)}</select>
        <div className="grid grid-cols-2 gap-2"><input required maxLength={120} className={field} placeholder="Quote reference" value={quote.reference} onChange={(e) => setQuote({ ...quote, reference: e.target.value })}/><input required maxLength={3} minLength={3} className={field} placeholder="Currency (INR)" value={quote.currency} onChange={(e) => setQuote({ ...quote, currency: e.target.value.toUpperCase() })}/></div>
        <select required className={field} value={quote.stockId} onChange={(e) => setQuote({ ...quote, stockId: e.target.value })}><option value="">Stock item</option>{stock.map((s) => <option key={s.id} value={s.id}>{s.name}{s.sku ? " · "+s.sku : ""}</option>)}</select>
        <div className="grid grid-cols-2 gap-2"><input required type="number" min="0.0001" step="0.0001" className={field} placeholder="Quantity" value={quote.quantity} onChange={(e) => setQuote({ ...quote, quantity: e.target.value })}/><input required type="number" min="0" step="0.0001" className={field} placeholder="Unit price" value={quote.price} onChange={(e) => setQuote({ ...quote, price: e.target.value })}/></div>
        <div className="grid grid-cols-3 gap-2"><input type="number" min="0" max="100" step="0.0001" className={field} placeholder="Tax %" value={quote.tax} onChange={(e) => setQuote({ ...quote, tax: e.target.value })}/><input type="date" className={field} value={quote.validUntil} onChange={(e) => setQuote({ ...quote, validUntil: e.target.value })}/><input type="number" min="0" max="3650" className={field} placeholder="Lead days" value={quote.leadTime} onChange={(e) => setQuote({ ...quote, leadTime: e.target.value })}/></div>
        <input maxLength={200} className={field} placeholder="Payment terms" value={quote.terms} onChange={(e) => setQuote({ ...quote, terms: e.target.value })}/>
        <button className={primary} disabled={busy}>Save quotation</button>
      </form>

      <form onSubmit={matchBill} className="space-y-3 rounded-xl border border-slate-200 p-4">
        <div><h4 className="text-sm font-bold text-slate-900">Three-way supplier bill match</h4><p className="text-xs text-slate-500">Compare approved PO value, received quantity value and supplier bill total.</p></div>
        <select required className={field} value={bill.orderId} onChange={(e) => setBill({ ...bill, orderId: e.target.value })}><option value="">Approved purchase order</option>{data.purchase_orders.filter((o) => o.approval_status === "approved").map((o) => <option key={o.id} value={o.id}>{o.supplier_name} · {o.id.slice(0,8)}</option>)}</select>
        <input required maxLength={120} className={field} placeholder="Supplier bill reference" value={bill.reference} onChange={(e) => setBill({ ...bill, reference: e.target.value })}/>
        <div className="grid grid-cols-2 gap-2"><input required type="date" className={field} value={bill.date} onChange={(e) => setBill({ ...bill, date: e.target.value })}/><input required maxLength={3} minLength={3} className={field} placeholder="Currency" value={bill.currency} onChange={(e) => setBill({ ...bill, currency: e.target.value.toUpperCase() })}/></div>
        <div className="grid grid-cols-2 gap-2"><input required type="number" min="0" step="0.01" className={field} placeholder="Bill subtotal (pre-tax)" value={bill.total} onChange={(e) => setBill({ ...bill, total: e.target.value })}/><input type="number" min="0" step="0.01" className={field} placeholder="Tolerance" value={bill.tolerance} onChange={(e) => setBill({ ...bill, tolerance: e.target.value })}/></div>
        <button className={primary} disabled={busy}>Run three-way match</button>
      </form>
    </div>}

    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200"><div className="border-b border-slate-100 px-4 py-3"><h4 className="text-sm font-bold text-slate-900">Supplier quote comparison</h4></div>
        {!data.quotes.length ? <p className="p-4 text-xs text-slate-500">No quotations captured yet.</p> : <div className="divide-y divide-slate-100">{data.quotes.map((q) => <article key={q.id} className="p-4"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{q.supplier_name} · {q.quote_reference}</p><span className="text-[10px] font-bold uppercase text-slate-500">{q.status}</span></div><p className="mt-1 text-[11px] text-slate-500">{q.currency_code} · {q.lead_time_days ?? "—"} days · {q.payment_terms || "Terms not set"} · Valid until {q.valid_until || "not specified"}</p>{(q.items || []).map((item) => <p key={item.stock_id} className="mt-2 text-xs text-slate-700">{item.stock_name}: {item.quantity} × {money(item.unit_price, q.currency_code)} + {item.tax_rate}% tax</p>)}{canReview && !["accepted","rejected","expired"].includes(q.status) && <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={() => setQuoteStatus(q,"shortlisted")}>Shortlist</button><button type="button" className={primary} disabled={busy} onClick={() => setQuoteStatus(q,"accepted")}>Accept quote</button><button type="button" className={secondary} disabled={busy} onClick={() => setQuoteStatus(q,"rejected")}>Reject</button></div>}</article>)}</div>}
      </div>
      <div className="rounded-xl border border-slate-200"><div className="border-b border-slate-100 px-4 py-3"><div className="flex items-center gap-2"><FileCheck2 className="h-4 w-4 text-blue-700"/><h4 className="text-sm font-bold text-slate-900">Supplier bill exceptions</h4></div></div>
        {!data.bills.length ? <p className="p-4 text-xs text-slate-500">No supplier bills matched yet.</p> : <div className="divide-y divide-slate-100">{data.bills.map((item) => <article key={item.id} className="p-4"><div className="flex justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{item.bill_reference}</p><span className={"text-[10px] font-bold uppercase " + (item.match_status === "matched" ? "text-emerald-700" : "text-amber-700")}>{item.match_status}</span></div><p className="mt-1 text-xs text-slate-600">Bill {money(item.declared_total, item.currency_code)} · Received {money(item.matched_total, item.currency_code)} · Variance {money(item.variance_total, item.currency_code)}</p></article>)}</div>}
      </div>
    </div>
    <p className="text-[10px] text-slate-500">A successful match is a procurement control result, not an accounting journal or payment. Supplier payable settlement remains in the accounting workflow.</p>
    <WorkspaceInventoryApiAccess user={user}/>
  </section>;
}
