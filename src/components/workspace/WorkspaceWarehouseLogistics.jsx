import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/api/backendClient";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700";
const key = () => crypto.randomUUID();
const quantity = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 4 });

export default function WorkspaceWarehouseLogistics({ user, warehouses = [], stock = [] }) {
  const [workspaceId, setWorkspaceId] = useState("");
  const [bins, setBins] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [movements, setMovements] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [binForm, setBinForm] = useState({ warehouseId: "", code: "", name: "", type: "storage" });
  const [putaway, setPutaway] = useState({ binId: "", stockId: "", quantity: "", reason: "Putaway after goods receipt" });
  const [transfer, setTransfer] = useState({ fromBinId: "", toBinId: "", stockId: "", quantity: "", reason: "Internal bin transfer" });
  const [reserve, setReserve] = useState({ stockId: "", quantity: "", type: "sales_order", documentId: "" });
  const [dispatch, setDispatch] = useState({ binId: "", stockId: "", quantity: "", reason: "Sales order dispatch", type: "sales_order", documentId: "", reservationId: "" });

  const refresh = useCallback(async (id = workspaceId) => {
    if (!id) return;
    const { data, error } = await supabase.rpc("main_workspace_list_warehouse_logistics", { p_workspace_id: id });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.reason || "Could not load warehouse logistics.");
    setBins(data.bins || []);
    setReservations(data.reservations || []);
    setMovements(data.movements || []);
  }, [workspaceId]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!user?.id) return;
      const { data, error } = await supabase.from("profiles").select("workspace_id").eq("id", user.id).single();
      if (error) throw error;
      if (active) {
        setWorkspaceId(data.workspace_id);
        await refresh(data.workspace_id);
      }
    })().catch((e) => { if (active) setError(e.message || "Could not load warehouse workspace."); });
    return () => { active = false; };
  }, [user?.id, refresh]);

  const run = async (action, success) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await action();
      if (result?.ok === false) throw new Error(result.reason || "Operation rejected.");
      await refresh();
      setNotice(success);
      return true;
    } catch (e) {
      setError(e.message || "The operation could not be completed.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createBin = (e) => {
    e.preventDefault();
    return run(async () => {
      const { data, error } = await supabase.rpc("main_workspace_create_warehouse_bin", {
        p_workspace_id: workspaceId, p_warehouse_id: binForm.warehouseId,
        p_code: binForm.code, p_name: binForm.name, p_bin_type: binForm.type,
      });
      if (error) throw error;
      setBinForm({ warehouseId: "", code: "", name: "", type: "storage" });
      return data;
    }, "Warehouse bin created.");
  };

  const putStockAway = (e) => {
    e.preventDefault();
    const requestKey = key();
    return run(async () => {
      const { data, error } = await supabase.rpc("main_workspace_putaway_to_bin", {
        p_workspace_id: workspaceId, p_stock_id: putaway.stockId, p_bin_id: putaway.binId,
        p_quantity: Number(putaway.quantity), p_reason: putaway.reason, p_idempotency_key: requestKey,
      });
      if (error) throw error;
      setPutaway({ ...putaway, quantity: "" });
      return data;
    }, "Stock putaway recorded.");
  };

  const moveBetweenBins = (e) => {
    e.preventDefault();
    const requestKey = key();
    return run(async () => {
      const { data, error } = await supabase.rpc("main_workspace_move_between_bins", {
        p_workspace_id: workspaceId, p_stock_id: transfer.stockId,
        p_from_bin_id: transfer.fromBinId, p_to_bin_id: transfer.toBinId,
        p_quantity: Number(transfer.quantity), p_reason: transfer.reason, p_idempotency_key: requestKey,
      });
      if (error) throw error;
      setTransfer({ ...transfer, quantity: "" });
      return data;
    }, "Bin-to-bin transfer recorded.");
  };

  const createReservation = (e) => {
    e.preventDefault();
    const requestKey = key();
    return run(async () => {
      const { data, error } = await supabase.rpc("main_workspace_reserve_stock", {
        p_workspace_id: workspaceId, p_stock_id: reserve.stockId,
        p_quantity: Number(reserve.quantity), p_source_document_type: reserve.type,
        p_source_document_id: reserve.documentId.trim(), p_idempotency_key: requestKey,
      });
      if (error) throw error;
      setReserve({ ...reserve, quantity: "", documentId: "" });
      return data;
    }, "Stock reservation created.");
  };

  const releaseReservation = (id) => run(async () => {
    const { data, error } = await supabase.rpc("main_workspace_release_stock_reservation", {
      p_workspace_id: workspaceId, p_reservation_id: id, p_reason: "Released from Warehouse Logistics",
    });
    if (error) throw error;
    return data;
  }, "Reservation released.");

  const dispatchFromBin = (e) => {
    e.preventDefault();
    const requestKey = key();
    return run(async () => {
      const { data, error } = await supabase.rpc("main_workspace_dispatch_from_bin", {
        p_workspace_id: workspaceId, p_stock_id: dispatch.stockId, p_bin_id: dispatch.binId,
        p_quantity: Number(dispatch.quantity), p_reason: dispatch.reason,
        p_source_document_type: dispatch.type, p_source_document_id: dispatch.documentId.trim(),
        p_reservation_id: dispatch.reservationId || null, p_idempotency_key: requestKey,
      });
      if (error) throw error;
      setDispatch({ ...dispatch, quantity: "" });
      return data;
    }, "Outbound dispatch posted to the stock ledger.");
  };

  const activeBins = bins.filter((bin) => bin.is_active);
  const putawayBin = activeBins.find((bin) => bin.id === putaway.binId);
  const transferFrom = activeBins.find((bin) => bin.id === transfer.fromBinId);
  const dispatchBin = activeBins.find((bin) => bin.id === dispatch.binId);
  const putawayStock = stock.filter((item) => item.warehouse_id === putawayBin?.warehouse_id);
  const transferStock = stock.filter((item) => item.warehouse_id === transferFrom?.warehouse_id
    && (transferFrom?.balances || []).some((balance) => balance.stock_id === item.id && Number(balance.quantity) > 0));
  const dispatchStock = stock.filter((item) => item.warehouse_id === dispatchBin?.warehouse_id
    && (dispatchBin?.balances || []).some((balance) => balance.stock_id === item.id && Number(balance.quantity) > 0));
  const availableReservations = reservations.filter((item) => item.status === "reserved"
    && Number(item.remaining_quantity) > 0 && (!item.expires_at || new Date(item.expires_at) > new Date()));
  const binBalanceTotal = useMemo(() => bins.reduce((sum, bin) => sum + (bin.balances || []).reduce((n, row) => n + Number(row.quantity || 0), 0), 0), [bins]);

  return <section className="space-y-5">
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-base font-bold text-slate-900">Warehouse locations & logistics</h3><p className="mt-1 text-xs text-slate-500">Bin locations, putaway, internal picking, reservations and outbound dispatch.</p></div>
        <button type="button" className={secondary} onClick={() => refresh().catch((e) => setError(e.message))}>Refresh</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Active bins</p><p className="mt-1 text-xl font-bold">{activeBins.length}</p></div>
        <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Allocated units</p><p className="mt-1 text-xl font-bold">{quantity(binBalanceTotal)}</p></div>
        <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Open reservations</p><p className="mt-1 text-xl font-bold">{availableReservations.length}</p></div>
      </div>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    <div className="grid gap-4 xl:grid-cols-2">
      <form onSubmit={createBin} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div><h4 className="font-bold text-slate-900">Create warehouse bin</h4><p className="text-xs text-slate-500">Unique location code within the selected warehouse.</p></div>
        <select required className={field} value={binForm.warehouseId} onChange={(e) => setBinForm({ ...binForm, warehouseId: e.target.value })}><option value="">Select warehouse</option>{warehouses.filter((w) => w.is_active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <div className="grid grid-cols-2 gap-2"><input required maxLength={40} className={field} placeholder="Bin code (e.g. A-01-01)" value={binForm.code} onChange={(e) => setBinForm({ ...binForm, code: e.target.value })}/><input required maxLength={120} className={field} placeholder="Bin name" value={binForm.name} onChange={(e) => setBinForm({ ...binForm, name: e.target.value })}/></div>
        <select className={field} value={binForm.type} onChange={(e) => setBinForm({ ...binForm, type: e.target.value })}><option value="receiving">Receiving</option><option value="storage">Storage</option><option value="dispatch">Dispatch</option><option value="quarantine">Quarantine</option></select>
        <button disabled={busy} className={primary}>Create bin</button>
      </form>

      <form onSubmit={putStockAway} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div><h4 className="font-bold text-slate-900">Putaway received stock</h4><p className="text-xs text-slate-500">Moves unallocated on-hand quantity into a bin; it does not increase stock again.</p></div>
        <select required className={field} value={putaway.binId} onChange={(e) => setPutaway({ ...putaway, binId: e.target.value, stockId: "" })}><option value="">Select destination bin</option>{activeBins.map((b) => <option key={b.id} value={b.id}>{b.warehouse_name} · {b.code}</option>)}</select>
        <select required className={field} value={putaway.stockId} onChange={(e) => setPutaway({ ...putaway, stockId: e.target.value })}><option value="">Select stock item</option>{putawayStock.map((s) => <option key={s.id} value={s.id}>{s.name} · on hand {quantity(s.quantity)}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={field} placeholder="Quantity" value={putaway.quantity} onChange={(e) => setPutaway({ ...putaway, quantity: e.target.value })}/>
        <input required minLength={3} maxLength={500} className={field} value={putaway.reason} onChange={(e) => setPutaway({ ...putaway, reason: e.target.value })}/>
        <button disabled={busy} className={primary}>Record putaway</button>
      </form>

      <form onSubmit={moveBetweenBins} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div><h4 className="font-bold text-slate-900">Move between bins</h4><p className="text-xs text-slate-500">Only active bins in the same warehouse can be selected.</p></div>
        <select required className={field} value={transfer.fromBinId} onChange={(e) => setTransfer({ ...transfer, fromBinId: e.target.value, stockId: "", toBinId: "" })}><option value="">From bin</option>{activeBins.map((b) => <option key={b.id} value={b.id}>{b.warehouse_name} · {b.code}</option>)}</select>
        <select required className={field} value={transfer.stockId} onChange={(e) => setTransfer({ ...transfer, stockId: e.target.value })}><option value="">Stock item</option>{transferStock.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select required className={field} value={transfer.toBinId} onChange={(e) => setTransfer({ ...transfer, toBinId: e.target.value })}><option value="">To bin</option>{activeBins.filter((b) => b.warehouse_id === transferFrom?.warehouse_id && b.id !== transfer.fromBinId).map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={field} placeholder="Quantity" value={transfer.quantity} onChange={(e) => setTransfer({ ...transfer, quantity: e.target.value })}/>
        <input required minLength={3} maxLength={500} className={field} value={transfer.reason} onChange={(e) => setTransfer({ ...transfer, reason: e.target.value })}/>
        <button disabled={busy} className={primary}>Move stock</button>
      </form>

      <form onSubmit={createReservation} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div><h4 className="font-bold text-slate-900">Reserve stock</h4><p className="text-xs text-slate-500">Uses Plivex's existing reservation ledger and prevents double allocation.</p></div>
        <select required className={field} value={reserve.stockId} onChange={(e) => setReserve({ ...reserve, stockId: e.target.value })}><option value="">Select stock item</option>{stock.filter((s) => Number(s.quantity) > 0).map((s) => <option key={s.id} value={s.id}>{s.name} · {quantity(s.quantity)} {s.unit || ""}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={field} placeholder="Quantity" value={reserve.quantity} onChange={(e) => setReserve({ ...reserve, quantity: e.target.value })}/>
        <div className="grid grid-cols-2 gap-2"><select className={field} value={reserve.type} onChange={(e) => setReserve({ ...reserve, type: e.target.value })}><option value="sales_order">Sales order</option><option value="work_order">Work order</option><option value="transfer_order">Transfer order</option><option value="other">Other</option></select><input required maxLength={160} className={field} placeholder="Document reference" value={reserve.documentId} onChange={(e) => setReserve({ ...reserve, documentId: e.target.value })}/></div>
        <button disabled={busy} className={primary}>Reserve stock</button>
      </form>

      <form onSubmit={dispatchFromBin} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div><h4 className="font-bold text-slate-900">Outbound dispatch</h4><p className="text-xs text-slate-500">Reduces the bin balance and posts the matching stock movement atomically.</p></div>
        <select required className={field} value={dispatch.binId} onChange={(e) => setDispatch({ ...dispatch, binId: e.target.value, stockId: "", reservationId: "" })}><option value="">Pick from bin</option>{activeBins.filter((b) => b.bin_type !== "quarantine").map((b) => <option key={b.id} value={b.id}>{b.warehouse_name} · {b.code}</option>)}</select>
        <select required className={field} value={dispatch.stockId} onChange={(e) => setDispatch({ ...dispatch, stockId: e.target.value, reservationId: "" })}><option value="">Stock item</option>{dispatchStock.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className={field} value={dispatch.reservationId} onChange={(e) => { const selected = availableReservations.find((item) => item.id === e.target.value); setDispatch({ ...dispatch, reservationId: e.target.value, type: selected?.source_document_type || dispatch.type, documentId: selected?.source_document_id || dispatch.documentId }); }}><option value="">Unreserved dispatch</option>{availableReservations.filter((r) => r.stock_id === dispatch.stockId && r.warehouse_id === dispatchBin?.warehouse_id).map((r) => <option key={r.id} value={r.id}>{r.source_document_type} · {r.source_document_id} · remaining {quantity(r.remaining_quantity)}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={field} placeholder="Quantity" value={dispatch.quantity} onChange={(e) => setDispatch({ ...dispatch, quantity: e.target.value })}/>
        <div className="grid grid-cols-2 gap-2"><select className={field} value={dispatch.type} onChange={(e) => setDispatch({ ...dispatch, type: e.target.value })}><option value="sales_order">Sales order</option><option value="delivery_note">Delivery note</option><option value="other">Other</option></select><input required maxLength={160} className={field} placeholder="Document reference" value={dispatch.documentId} onChange={(e) => setDispatch({ ...dispatch, documentId: e.target.value })}/></div>
        <input required minLength={3} maxLength={500} className={field} value={dispatch.reason} onChange={(e) => setDispatch({ ...dispatch, reason: e.target.value })}/>
        <button disabled={busy} className={primary}>Post dispatch</button>
      </form>
    </div>

    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3"><h4 className="font-bold text-slate-900">Bin register & balances</h4><p className="text-xs text-slate-500">Workspace-scoped locations and allocated stock.</p></div>
      {bins.length === 0 ? <p className="p-4 text-sm text-slate-500">No bins created yet.</p> : <div className="divide-y divide-slate-100">{bins.map((bin) => <div key={bin.id} className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-slate-900">{bin.code} · {bin.name}</p><p className="text-xs text-slate-500">{bin.warehouse_name} · {bin.bin_type}</p></div><span className="text-xs text-slate-500">{bin.is_active ? "Active" : "Inactive"}</span></div>{(bin.balances || []).length === 0 ? <p className="mt-2 text-xs text-slate-400">Empty</p> : <div className="mt-2 flex flex-wrap gap-2">{bin.balances.map((row) => <span key={row.stock_id} className="rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-700">{row.stock_name}: {quantity(row.quantity)} {row.unit || ""}</span>)}</div>}</div>)}</div>}
    </div>

    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3"><h4 className="font-bold text-slate-900">Stock reservations</h4><p className="text-xs text-slate-500">Open commitments and remaining quantities.</p></div>
      {reservations.length === 0 ? <p className="p-4 text-sm text-slate-500">No reservations yet.</p> : <div className="divide-y divide-slate-100">{reservations.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="text-sm font-semibold text-slate-900">{r.stock_name} · {r.source_document_type} {r.source_document_id}</p><p className="text-xs text-slate-500">{quantity(r.remaining_quantity)} remaining of {quantity(r.quantity)} · {r.status}</p></div>{r.status === "reserved" && <button type="button" disabled={busy} className={secondary} onClick={() => releaseReservation(r.id)}>Release</button>}</div>)}</div>}
    </div>

    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3"><h4 className="font-bold text-slate-900">Recent bin activity</h4><p className="text-xs text-slate-500">Append-only location movement history.</p></div>
      {movements.length === 0 ? <p className="p-4 text-sm text-slate-500">No bin movements recorded yet.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Date</th><th className="p-3">Item</th><th className="p-3">Movement</th><th className="p-3">Route</th><th className="p-3">Qty</th><th className="p-3">Reason</th></tr></thead><tbody className="divide-y divide-slate-100">{movements.map((m) => <tr key={m.id}><td className="p-3">{new Date(m.created_at).toLocaleString()}</td><td className="p-3">{m.stock_name}</td><td className="p-3">{m.movement_type}</td><td className="p-3">{m.from_bin || "—"} → {m.to_bin || "Outbound"}</td><td className="p-3">{quantity(m.quantity)}</td><td className="p-3">{m.reason}</td></tr>)}</tbody></table></div>}
    </div>
  </section>;
}
