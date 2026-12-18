import { useMemo } from "react";
import { formatMoney } from "@/lib/currency";

const number = (value) => Number(value || 0);
const dayMs = 86400000;
const dateKey = (value) => String(value || "").slice(0, 10);
const label = (value) => String(value || "").replaceAll("_", " ");
const panel = "rounded-xl border border-slate-200 bg-white p-4";
const metric = "rounded-lg bg-slate-50 p-3";
const button = "rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100";

export default function WorkspaceInventoryIntelligence({
  stock = [], movements = [], orders = [], orderItems = [], suppliers = [], user,
  onUseReorderSuggestion,
}) {
  const currency = user?.currency_code || "INR";
  const locale = user?.locale_code;
  const now = new Date();
  const since30 = new Date(now.getTime() - 30 * dayMs);
  const since90 = new Date(now.getTime() - 90 * dayMs);

  const analysis = useMemo(() => {
    const recent = movements.filter((m) => m.created_at && new Date(m.created_at) >= since90);
    const demand = new Map();
    const movementByStock = new Map();
    recent.forEach((movement) => {
      const rows = movementByStock.get(movement.stock_id) || [];
      rows.push(movement);
      movementByStock.set(movement.stock_id, rows);
      const delta = number(movement.quantity_delta);
      if (delta < 0 && ["sales_dispatch", "sale", "sales", "order_fulfilment"].includes(movement.movement_type)) {
        demand.set(movement.stock_id, (demand.get(movement.stock_id) || 0) + Math.abs(delta));
      }
    });

    const reorder = stock.map((item) => {
      const sold30 = (movementByStock.get(item.id) || []).filter((m) =>
        new Date(m.created_at) >= since30 && number(m.quantity_delta) < 0
        && ["sales_dispatch", "sale", "sales", "order_fulfilment"].includes(m.movement_type)
      ).reduce((sum, m) => sum + Math.abs(number(m.quantity_delta)), 0);
      const daily = sold30 / 30;
      const threshold = Math.max(number(item.low_stock), daily * 14);
      const target = Math.ceil(daily * 30 + number(item.low_stock));
      const suggested = Math.max(0, target - number(item.quantity));
      return { ...item, sold30, daily, threshold, suggested, daysCover: daily > 0 ? number(item.quantity) / daily : null };
    }).filter((item) => item.suggested > 0)
      .sort((a, b) => b.suggested * number(b.purchase_cost) - a.suggested * number(a.purchase_cost));

    const supplierStats = suppliers.map((supplier) => {
      const supplierOrders = orders.filter((order) => order.supplier_id === supplier.id);
      const delivered = supplierOrders.filter((order) => ["received", "completed", "closed"].includes(String(order.status).toLowerCase()));
      const overdue = supplierOrders.filter((order) => order.expected_date && order.expected_date < dateKey(now)
        && !["received", "completed", "closed", "cancelled"].includes(String(order.status).toLowerCase()));
      const value = supplierOrders.reduce((sum, order) => sum + orderItems.filter((line) => line.purchase_order_id === order.id)
        .reduce((lineSum, line) => lineSum + number(line.quantity_ordered) * number(line.unit_cost), 0), 0);
      return { ...supplier, orderCount: supplierOrders.length, deliveredCount: delivered.length, overdueCount: overdue.length, value };
    }).sort((a, b) => a.overdueCount - b.overdueCount || b.deliveredCount - a.deliveredCount || b.orderCount - a.orderCount);

    const anomalies = [];
    movementByStock.forEach((rows, stockId) => {
      const negative = rows.filter((m) => number(m.quantity_delta) < 0);
      if (negative.length < 4) return;
      const values = negative.map((m) => Math.abs(number(m.quantity_delta))).sort((a, b) => a - b);
      const median = values[Math.floor(values.length / 2)] || 0;
      negative.filter((m) => median > 0 && Math.abs(number(m.quantity_delta)) >= Math.max(median * 5, median + 10))
        .forEach((m) => anomalies.push({ ...m, stockName: stock.find((item) => item.id === stockId)?.name || "Stock item", median }));
    });
    anomalies.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const totalValue = stock.reduce((sum, item) => sum + number(item.quantity) * number(item.purchase_cost), 0);
    const lowCount = stock.filter((item) => number(item.quantity) <= number(item.low_stock)).length;
    const openOrders = orders.filter((order) => !["received", "completed", "closed", "cancelled"].includes(String(order.status).toLowerCase())).length;
    return { reorder, supplierStats, anomalies, totalValue, lowCount, openOrders, recentCount: recent.length };
  }, [stock, movements, orders, orderItems, suppliers, since30.toDateString(), since90.toDateString()]);

  const recommendation = analysis.reorder[0];
  const recentOrders = orders.slice().sort((a, b) => new Date(b.created_at || b.order_date) - new Date(a.created_at || a.order_date)).slice(0, 8);

  return <section className="space-y-4">
    <div className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-base font-bold text-slate-900">Enterprise procurement intelligence</h3>
          <p className="mt-1 text-xs text-slate-500">Evidence-based inventory signals from this workspace's loaded stock, purchase and movement records. No automatic purchasing.</p></div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">90-day analysis window</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className={metric}><p className="text-[10px] font-semibold uppercase text-slate-500">Stock valuation</p><p className="mt-1 text-lg font-bold">{formatMoney(analysis.totalValue, currency, locale)}</p></div>
        <div className={metric}><p className="text-[10px] font-semibold uppercase text-slate-500">Reorder signals</p><p className="mt-1 text-lg font-bold">{analysis.reorder.length}</p></div>
        <div className={metric}><p className="text-[10px] font-semibold uppercase text-slate-500">Low stock lines</p><p className="mt-1 text-lg font-bold">{analysis.lowCount}</p></div>
        <div className={metric}><p className="text-[10px] font-semibold uppercase text-slate-500">Open purchase orders</p><p className="mt-1 text-lg font-bold">{analysis.openOrders}</p></div>
      </div>
    </div>

    <div className={panel}>
      <h4 className="font-bold text-slate-900">AI procurement assistant</h4>
      <p className="mt-1 text-xs text-slate-500">Transparent rule-based recommendations; signals are not a substitute for reviewing supplier quotes or demand changes.</p>
      {recommendation ? <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/60 p-3">
        <p className="text-sm font-semibold text-slate-900">Priority: review replenishment for {recommendation.name}</p>
        <p className="mt-1 text-xs text-slate-600">On hand: {number(recommendation.quantity)} {recommendation.unit || ""}. Recent recorded sales dispatch: {recommendation.sold30.toFixed(2)} over 30 days. Estimated cover: {recommendation.daysCover == null ? "Not enough demand history" : recommendation.daysCover.toFixed(1) + " days"}.</p>
        <p className="mt-1 text-xs text-slate-600">Suggested draft quantity: {recommendation.suggested} {recommendation.unit || ""} (30-day demand target plus current low-stock threshold).</p>
        <button type="button" className={button + " mt-3"} onClick={() => onUseReorderSuggestion?.(recommendation)}>Prepare purchase-order draft</button>
      </div> : <p className="mt-3 text-sm text-slate-500">No replenishment suggestion from current stock thresholds and recent recorded sales movements.</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">• Review items at or below their configured low-stock threshold.</p>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">• Confirm demand trend and supplier availability before approving any purchase.</p>
      </div>
    </div>

    <div className="grid gap-4 xl:grid-cols-2">
      <div className={panel}>
        <h4 className="font-bold text-slate-900">Demand forecast & smart reordering</h4>
        <p className="mt-1 text-xs text-slate-500">30-day recorded sales-dispatch velocity; recommendations are advisory.</p>
        {analysis.reorder.length ? <div className="mt-3 space-y-3">{analysis.reorder.slice(0, 12).map((item) => <div key={item.id} className="border-b border-slate-100 pb-3 last:border-0">
          <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold text-slate-800">{item.name}</p><p className="text-[11px] text-slate-500">{item.daysCover == null ? "Demand history unavailable" : item.daysCover.toFixed(1) + " days cover"} · {item.sold30.toFixed(2)} dispatched / 30d</p></div><p className="text-sm font-bold tabular-nums">{item.suggested} {item.unit || ""}</p></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: Math.min(100, item.threshold > 0 ? number(item.quantity) / item.threshold * 100 : 0) + "%" }}/></div>
        </div>)}</div> : <p className="mt-3 text-sm text-slate-500">No reorder candidates at present.</p>}
      </div>

      <div className={panel}>
        <h4 className="font-bold text-slate-900">Supplier intelligence</h4>
        <p className="mt-1 text-xs text-slate-500">Observed purchase-order history only; no external credit or quality claims.</p>
        {analysis.supplierStats.length ? <div className="mt-3 space-y-2">{analysis.supplierStats.slice(0, 10).map((supplier) => <div key={supplier.id} className="rounded-lg bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold text-slate-800">{supplier.name || supplier.company_name || "Supplier"}</p><span className="text-[10px] text-slate-500">{supplier.orderCount} orders</span></div>
          <p className="mt-1 text-xs text-slate-600">{supplier.deliveredCount} completed · {supplier.overdueCount} overdue · {formatMoney(supplier.value, currency, locale)} ordered</p>
        </div>)}</div> : <p className="mt-3 text-sm text-slate-500">Approved supplier records will appear after the supplier directory loads.</p>}
      </div>
    </div>

    <div className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-bold text-slate-900">Fraud & anomaly signals</h4><p className="mt-1 text-xs text-slate-500">Flags unusually large negative stock movements for human review; a flag is not proof of fraud.</p></div><span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">{analysis.anomalies.length} signals</span></div>
      {analysis.anomalies.length ? <div className="mt-3 divide-y divide-slate-100">{analysis.anomalies.slice(0, 12).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="text-sm font-semibold text-slate-800">{item.stockName}</p><p className="text-[11px] text-slate-500">{new Date(item.created_at).toLocaleString()} · {label(item.movement_type)}</p></div><p className="text-sm font-bold text-amber-800">{number(item.quantity_delta).toLocaleString()} units · median {item.median}</p></div>)}</div> : <p className="mt-3 text-sm text-slate-500">No unusual large negative movements detected in the available sample.</p>}
    </div>

    <div className={panel}>
      <h4 className="font-bold text-slate-900">Advanced reports & analytics</h4>
      <p className="mt-1 text-xs text-slate-500">Current inventory exposure and recent procurement activity.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Movement records analysed</p><p className="mt-1 text-xl font-bold">{analysis.recentCount}</p></div>
        <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Suppliers assessed</p><p className="mt-1 text-xl font-bold">{analysis.supplierStats.length}</p></div>
      </div>
      <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-xs"><thead className="text-left text-[10px] uppercase text-slate-500"><tr><th className="py-2">Purchase order</th><th className="py-2">Supplier</th><th className="py-2">Date</th><th className="py-2">Status</th><th className="py-2 text-right">Value</th></tr></thead><tbody className="divide-y divide-slate-100">{recentOrders.map((order) => {
        const value = orderItems.filter((line) => line.purchase_order_id === order.id).reduce((sum, line) => sum + number(line.quantity_ordered) * number(line.unit_cost), 0);
        const supplier = suppliers.find((item) => item.id === order.supplier_id);
        return <tr key={order.id}><td className="py-2 font-mono">{order.supplier_reference || String(order.id).slice(0, 8)}</td><td className="py-2">{supplier?.name || order.supplier_name || "—"}</td><td className="py-2">{dateKey(order.order_date || order.created_at)}</td><td className="py-2 capitalize">{label(order.status)}</td><td className="py-2 text-right tabular-nums">{formatMoney(value, currency, locale)}</td></tr>;
      })}</tbody></table>{!recentOrders.length && <p className="py-4 text-center text-xs text-slate-500">No purchase orders to report yet.</p>}</div>
    </div>
    <p className="text-[10px] text-slate-400">Data coverage: up to 500 records per source are loaded by the Inventory & Procurement workspace. Forecast and anomaly results are limited to that sample. No purchase order is submitted automatically.</p>
  </section>;
}
