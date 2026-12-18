import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function WorkspaceFulfilment({ workspaceId, role }) {
  const [records, setRecords] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [stock, setStock] = useState([]);
  const [draftInvoices, setDraftInvoices] = useState([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [selectedStockId,setSelectedStockId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const retries = useRef(new Map());
  const canClose = role === "admin" || role === "manager";

  const refresh = useCallback(async () => {
    const [fulfilments, locations, items, invoices] = await Promise.all([
      supabase.rpc("main_workspace_list_fulfilments", { p_workspace_id: workspaceId }),
      supabase.from("warehouses").select("id,name").eq("workspace_id", workspaceId).eq("is_active", true).order("name"),
      supabase.rpc("main_workspace_list_stock_availability", { p_workspace_id: workspaceId }),
      canClose ? supabase.from("invoices").select("id,number,client_name").eq("workspace_id", workspaceId)
        .eq("is_draft", true).is("fulfilment_id", null).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    ]);
    if (fulfilments.error || locations.error || items.error || !fulfilments.data?.ok || !items.data?.ok) {
      throw new Error("Could not load stock fulfilment.");
    }
    setRecords(fulfilments.data.fulfilments);
    setWarehouses(locations.data || []);
    setStock(items.data?.items || []);
    setDraftInvoices(invoices.data || []);
  }, [workspaceId, canClose]);

  useEffect(() => {
    refresh().catch(failure => setError(failure.message));
  }, [refresh]);

  const act = async (routine, parameters, idempotent = false) => {
    setBusy(true);
    setError("");
    setNotice("");
    const key = JSON.stringify([workspaceId, routine, parameters]);
    try {
      if (idempotent && !retries.current.has(key)) retries.current.set(key, crypto.randomUUID());
      const { data, error: requestError } = await supabase.rpc(routine, {
        p_workspace_id: workspaceId,
        ...parameters,
        ...(idempotent ? { p_idempotency_key: retries.current.get(key) } : {}),
      });
      if (requestError || !data?.ok) throw new Error(requestError?.message || data?.reason || "The action could not be saved.");
      setNotice("Fulfilment updated.");
      await refresh();
      retries.current.delete(key);
    } catch (failure) {
      setError(failure.message.replaceAll("_", " "));
    } finally {
      setBusy(false);
    }
  };

  const selectedStock=stock.find(item=>item.id===selectedStockId);
  const create = event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const quantity=Number(values.get("quantity"));
    if(!selectedStock || !Number.isFinite(quantity) || quantity<=0 || quantity>Number(selectedStock.available)){setError("Requested quantity exceeds available stock. Check On-hand, Reserved and Available values.");return;}
    act("main_workspace_create_fulfilment", {
      p_warehouse_id: warehouseId,
      p_source_document_type: "manual_order",
      p_source_document_id: values.get("reference").trim(),
      p_lines: [{ stock_id: values.get("stock"), quantity: values.get("quantity") }],
    }, true);
  };

  return <section className="rounded-2xl border bg-white p-4 sm:p-5">
    <h2 className="font-semibold">Warehouse fulfilment</h2>
    <p className="mt-1 text-xs text-slate-600">Reserve and ship stock by warehouse. Use a separate order reference from any delivery challan that already reserves these units.</p>
    <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={create}>
      <label className="text-xs">Warehouse<select value={warehouseId} required className={field} onChange={event => {setWarehouseId(event.target.value);setSelectedStockId("");}}>
        <option value="">Choose warehouse</option>
        {warehouses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label className="text-xs">Stock item<select key={warehouseId} name="stock" required className={field} value={selectedStockId} onChange={event=>setSelectedStockId(event.target.value)}>
        <option value="">Choose stock item</option>
        {stock.filter(item => item.warehouse_id === warehouseId).map(item => <option key={item.id} value={item.id} disabled={Number(item.available)<=0}>{item.name} · On-hand {item.on_hand} · Reserved {item.reserved} · Available {item.available}</option>)}
      </select></label>
      <label className="text-xs">Order reference<input required name="reference" className={field} maxLength={120} /></label>
      <label className="text-xs">Quantity<input required name="quantity" className={field} type="number" min="0.000001" max={selectedStock?.available??undefined} step="0.000001" /></label>
      <button className={button} disabled={busy||!selectedStock||Number(selectedStock.available)<=0}>Reserve stock</button>
    </form>

    <div className="mt-4 overflow-x-auto"><h3 className="text-sm font-semibold">Stock availability</h3><table className="mt-2 w-full min-w-[420px] text-xs"><thead><tr className="border-b text-left text-slate-500"><th className="py-2">Item</th><th>Warehouse</th><th>On-hand</th><th>Reserved</th><th>Available</th></tr></thead><tbody>{stock.map(item=><tr key={item.id} className="border-b border-slate-100"><td className="py-2">{item.name}</td><td>{warehouses.find(warehouse=>warehouse.id===item.warehouse_id)?.name||"—"}</td><td className="tabular-nums">{item.on_hand}</td><td className="tabular-nums">{item.reserved}</td><td className={"tabular-nums font-semibold "+(Number(item.available)<=0?"text-red-700":"text-emerald-700")}>{item.available}</td></tr>)}</tbody></table></div>
    <div className="mt-4 space-y-3">
      {records.map(record => <article key={record.id} className="space-y-2 rounded-lg border p-3 text-xs">
        <p className="font-semibold">{record.reference} · {record.warehouse} · {record.status.replaceAll("_", " ")}</p>
        {record.lines.map(line => <p key={line.id}>
          {line.stock_name} · {line.ordered} ordered · {line.reserved} reserved · {line.backorder} backordered · {line.dispatched} shipped · {line.delivered} delivered · {line.returned || 0} returned
        </p>)}
        {["reserved", "backordered", "partially_dispatched"].includes(record.status) && record.lines.some(line => Number(line.reserved) > Number(line.dispatched)) &&
          <button type="button" className={button} disabled={busy} onClick={() => act("main_workspace_set_fulfilment_stage", { p_fulfilment_id: record.id, p_next_stage: "picking" })}>Start picking</button>}
        {record.status === "picking" &&
          <button type="button" className={button} disabled={busy} onClick={() => act("main_workspace_set_fulfilment_stage", { p_fulfilment_id: record.id, p_next_stage: "packed" })}>Mark packed</button>}
        {record.lines.filter(line => Number(line.backorder) > 0 && ["backordered", "partially_dispatched", "partially_delivered"].includes(record.status)).map(line =>
          <button key={line.id} type="button" className={button} disabled={busy} onClick={() => act("main_workspace_replenish_fulfilment_backorder", { p_fulfilment_id: record.id, p_line_id: line.id }, true)}>Reserve backorder for {line.stock_name}</button>)}
        {["packed", "partially_dispatched", "partially_delivered"].includes(record.status) &&
          <ShipmentForm record={record} mode="dispatch" busy={busy} act={act} />}
        {["dispatched", "partially_dispatched", "partially_delivered"].includes(record.status) &&
          <ShipmentForm record={record} mode="delivery" busy={busy} act={act} />}
        {canClose && ["delivered", "closed"].includes(record.status) && <>
          {draftInvoices.length > 0 && <form className="flex flex-wrap gap-2 border-t pt-2" onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            act("main_workspace_link_invoice_to_fulfilment", { p_fulfilment_id: record.id, p_invoice_id: values.get("invoice") });
          }}>
            <select name="invoice" className={field} aria-label="Draft invoice to link" required>
              <option value="">Select draft invoice</option>
              {draftInvoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.number} · {invoice.client_name}</option>)}
            </select>
            <button className={button} disabled={busy}>Link invoice before issue</button>
          </form>}
          <ReturnForm record={record} busy={busy} act={act} />
        </>}
        {canClose && (record.status === "delivered" || ["reserved", "backordered", "picking", "packed"].includes(record.status)) && <form className="flex gap-2" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          act(record.status === "delivered" ? "main_workspace_close_fulfilment" : "main_workspace_cancel_fulfilment", {
            p_fulfilment_id: record.id, p_reason: values.get("reason"),
          });
        }}>
          <input className={field} aria-label="Closure or cancellation reason" name="reason" placeholder="Reason" minLength={5} maxLength={500} required />
          <button className={button} disabled={busy}>{record.status === "delivered" ? "Close" : "Cancel fulfilment"}</button>
        </form>}
      </article>)}
    </div>
    {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-3 text-xs text-emerald-800">{notice}</p>}
  </section>;
}

function ShipmentForm({ record, mode, busy, act }) {
  const delivery = mode === "delivery";
  const lines = record.lines.map(line => ({
    ...line,
    available: Math.round((delivery ? Number(line.dispatched) - Number(line.delivered) : Number(line.reserved) - Number(line.dispatched)) * 1e6) / 1e6,
  })).filter(line => line.available > 0);
  if (!lines.length) return null;
  return <form className="space-y-2 border-t pt-2" onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const items = lines.map(line => ({ line_id: line.id, quantity: values.get(line.id) })).filter(item => Number(item.quantity) > 0);
    if (!items.length) return;
    act(delivery ? "main_workspace_record_fulfilment_delivery" : "main_workspace_dispatch_fulfilment", {
      p_fulfilment_id: record.id,
      p_items: items,
      ...(delivery ? { p_pod: { reference: values.get("reference"), received_by: values.get("recipient") } } : {}),
    }, true);
  }}>
    {lines.map(line => <label key={line.id} className="block">{delivery ? "Delivered" : "Ship"} quantity for {line.stock_name}
      <input key={line.available} className={field} type="number" name={line.id} min="0" max={line.available} step="0.000001" defaultValue={line.available} />
    </label>)}
    {delivery && <div className="grid gap-2 sm:grid-cols-2">
      <input className={field} name="reference" placeholder="Proof of delivery reference" aria-label="Proof of delivery reference" minLength={2} maxLength={120} required />
      <input className={field} name="recipient" placeholder="Received by" aria-label="Received by" minLength={2} maxLength={120} required />
    </div>}
    <button disabled={busy} className={button}>{delivery ? "Record delivery" : "Dispatch selected quantities"}</button>
  </form>;
}


function ReturnForm({ record, busy, act }) {
  const lines = record.lines.map(line => ({
    ...line,
    remaining: Math.round((Number(line.delivered) - Number(line.returned || 0)) * 1e6) / 1e6,
  })).filter(line => line.remaining > 0);
  if (!lines.length) return null;
  return <details className="border-t pt-2">
    <summary className="cursor-pointer font-semibold">Record customer return</summary>
    <form className="mt-2 space-y-2" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const items = lines.map(line => ({ line_id: line.id, quantity: values.get(line.id) })).filter(line => Number(line.quantity) > 0);
      if (!items.length) return;
      act("main_workspace_record_fulfilment_return", {
        p_fulfilment_id: record.id, p_credit_note_number: values.get("creditNote"),
        p_tax_amount: values.get("tax"), p_reason: values.get("reason"), p_items: items,
      }, true);
    }}>
      <p>Use an issued credit note for the linked invoice. Only saleable units return to stock. Confirm the tax portion before posting the credit to the ledger.</p>
      {lines.map(line => <label className="block" key={line.id}>Return quantity for {line.stock_name}
        <input className={field} name={line.id} type="number" min="0" max={line.remaining} step="0.000001" defaultValue="0" />
      </label>)}
      <label className="block">Issued credit note number<input className={field} name="creditNote" maxLength={100} required /></label>
      <label className="block">Tax included in credit note<input className={field} name="tax" type="number" min="0" step="0.01" required /></label>
      <label className="block">Reason<input className={field} name="reason" minLength={5} maxLength={500} required /></label>
      <button className={button} disabled={busy}>Return stock and post credit</button>
    </form>
  </details>;
}
