import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/api/backendClient";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";

export default function WorkspaceFulfilment({ workspaceId, role }) {
  const [records, setRecords] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [stock, setStock] = useState([]);
  const [draftInvoices, setDraftInvoices] = useState([]);
  const [returns, setReturns] = useState([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [selectedStockId,setSelectedStockId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [carrierWebhook, setCarrierWebhook] = useState(null);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const retries = useRef(new Map());
  const canClose = role === "admin" || role === "manager";
  const canInspectReturns = canClose || role === "storekeeper";

  const refresh = useCallback(async () => {
    const [fulfilments, locations, items, invoices, returnRows] = await Promise.all([
      supabase.rpc("main_workspace_list_fulfilments", { p_workspace_id: workspaceId }),
      supabase.from("warehouses").select("id,name").eq("workspace_id", workspaceId).eq("is_active", true).order("name"),
      supabase.rpc("main_workspace_list_stock_availability", { p_workspace_id: workspaceId }),
      canClose ? supabase.from("invoices").select("id,number,client_name").eq("workspace_id", workspaceId)
        .eq("is_draft", true).is("fulfilment_id", null).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
      canInspectReturns ? supabase.rpc("main_workspace_list_fulfilment_returns", { p_workspace_id: workspaceId }) : Promise.resolve({ data: { ok: true, returns: [] } }),
    ]);
    if (fulfilments.error || locations.error || items.error || returnRows.error || !fulfilments.data?.ok || !items.data?.ok || !returnRows.data?.ok) {
      throw new Error("Could not load stock fulfilment.");
    }
    setRecords(fulfilments.data.fulfilments);
    setWarehouses(locations.data || []);
    setStock(items.data?.items || []);
    setDraftInvoices(invoices.data || []);
    setReturns(returnRows.data?.returns || []);
  }, [workspaceId, canClose, canInspectReturns]);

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

  const createCarrierWebhook = async () => {
    setWebhookBusy(true); setError(""); setNotice("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData?.user?.id) throw new Error("Sign in again before creating a carrier webhook.");
      const { data, error: rpcError } = await supabase.rpc("main_workspace_create_webhook_subscription", {
        p_workspace_id: workspaceId, p_user_id: authData.user.id, p_provider_key: "custom",
        p_label: "Carrier tracking updates", p_event_types: ["carrier.tracking_updated"],
      });
      if (rpcError) throw rpcError;
      if (!data?.ok || !data.secret || !data.subscription_id) throw new Error(data?.error || "Carrier webhook could not be created.");
      setCarrierWebhook({
        subscriptionId: data.subscription_id, secret: data.secret,
        endpoint: import.meta.env.VITE_SUPABASE_URL + "/functions/v1/carrier-webhook",
      });
      setNotice("Carrier webhook created. Copy the signing secret now; it is shown only once.");
    } catch (failure) { setError(failure.message || "Carrier webhook could not be created."); }
    finally { setWebhookBusy(false); }
  };

  const copyCarrierWebhook = async () => {
    if (!carrierWebhook) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(carrierWebhook, null, 2));
      setNotice("Carrier webhook endpoint and one-time secret copied.");
    } catch { setError("Clipboard access is unavailable. Copy the displayed endpoint, subscription ID and secret manually."); }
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
    {(role === "admin" || role === "manager") && <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Signed carrier tracking updates</h3><p className="mt-1 text-xs text-slate-500">Create a one-time HMAC webhook secret for normalized carrier status events.</p></div>
        <button type="button" className={button} disabled={webhookBusy} onClick={createCarrierWebhook}>Enable carrier webhook</button>
      </div>
      {carrierWebhook && <div className="mt-3 space-y-2 text-xs">
        <p className="break-all"><strong>Endpoint:</strong> {carrierWebhook.endpoint}</p>
        <p className="break-all"><strong>Subscription ID:</strong> {carrierWebhook.subscriptionId}</p>
        <p className="break-all"><strong>One-time signing secret:</strong> {carrierWebhook.secret}</p>
        <button type="button" className={button} onClick={copyCarrierWebhook}>Copy setup details</button>
        <button type="button" className={button} onClick={()=>setCarrierWebhook(null)}>Hide secret</button>
        <p className="text-slate-500">Store the secret in your carrier adapter. The webhook requires an HMAC-SHA256 signature and a unique provider event ID.</p>
      </div>}
    </div>}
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
        <p className="text-slate-600">Delivery state: <strong>{(record.delivery_state || "not_started").replaceAll("_", " ")}</strong>{record.carrier_name ? " · " + record.carrier_name : ""}{record.tracking_number ? " · " + record.tracking_number : ""}</p>
        {record.tracking_url && <a className="font-semibold text-blue-700 underline" href={record.tracking_url} target="_blank" rel="noreferrer">Track shipment</a>}
        {record.shipping_label_url && <a className="ml-3 font-semibold text-blue-700 underline" href={record.shipping_label_url} target="_blank" rel="noreferrer">Open shipping label</a>}
        {canInspectReturns && !["closed","cancelled"].includes(record.status) && <details className="border-t pt-2">
          <summary className="cursor-pointer font-semibold">Carrier & shipping label details</summary>
          <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            act("main_workspace_set_fulfilment_carrier", {
              p_fulfilment_id: record.id, p_carrier_code: values.get("carrier_code"),
              p_carrier_name: values.get("carrier_name"), p_service_level: values.get("service_level"),
              p_tracking_number: values.get("tracking_number"), p_tracking_url: values.get("tracking_url") || null,
              p_shipping_label_url: values.get("shipping_label_url") || null,
            });
          }}>
            <input className={field} name="carrier_name" aria-label="Carrier name" placeholder="Carrier name" required maxLength={120} defaultValue={record.carrier_name || ""}/>
            <input className={field} name="carrier_code" aria-label="Carrier code" placeholder="Carrier code (optional)" maxLength={40} defaultValue={record.carrier_code || ""}/>
            <input className={field} name="service_level" aria-label="Shipping service level" placeholder="Service level" maxLength={80} defaultValue={record.service_level || ""}/>
            <input className={field} name="tracking_number" aria-label="Tracking number" placeholder="Tracking number" maxLength={120} required defaultValue={record.tracking_number || ""}/>
            <input className={field} name="tracking_url" aria-label="Tracking URL" type="url" placeholder="https:// carrier tracking URL" defaultValue={record.tracking_url || ""}/>
            <input className={field} name="shipping_label_url" aria-label="Shipping label URL" type="url" placeholder="https:// shipping label URL" defaultValue={record.shipping_label_url || ""}/>
            <button className={button+" sm:col-span-2"} disabled={busy}>Save carrier details</button>
          </form>
        </details>}
        {canInspectReturns && !["closed","cancelled"].includes(record.status) && <details className="border-t pt-2">
          <summary className="cursor-pointer font-semibold">Record tracking event</summary>
          <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            act("main_workspace_record_fulfilment_tracking_event", {
              p_fulfilment_id: record.id, p_event_type: values.get("event_type"),
              p_event_at: new Date().toISOString(), p_location: values.get("location"),
              p_description: values.get("description"),
            }, true);
          }}>
            <select className={field} name="event_type" required defaultValue="in_transit" aria-label="Tracking event type">
              <option value="picked_up">Picked up</option><option value="in_transit">In transit</option>
              <option value="out_for_delivery">Out for delivery</option><option value="delivery_failed">Delivery failed</option>
              <option value="returned_to_sender">Returned to sender (RT0)</option><option value="delivered">Carrier marked delivered</option>
            </select>
            <input className={field} name="location" aria-label="Tracking location" placeholder="Location (optional)" maxLength={160}/>
            <input className={field+" sm:col-span-2"} name="description" aria-label="Tracking event note" placeholder="Event note (optional)" maxLength={1000}/>
            <button className={button+" sm:col-span-2"} disabled={busy || !record.tracking_number}>Save tracking event</button>
          </form>
          {record.delivery_state==="return_to_sender" && <p className="mt-2 text-amber-700">RT0 recorded. Stock remains dispatched until the warehouse receives and inspects the returned goods; no automatic stock increase occurs.</p>}
          {record.delivery_state==="carrier_delivered" && <p className="mt-2 text-slate-600">Carrier reported delivery. Record proof of delivery below to finalize the Plivex delivery quantities.</p>}
          {(record.tracking_events || []).map(event => <p key={event.id} className="mt-2 border-t pt-2 text-slate-600">{new Date(event.event_at).toLocaleString()} · {event.event_type.replaceAll("_"," ")}{event.location ? " · "+event.location : ""}{event.description ? " · "+event.description : ""}</p>)}
        </details>}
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
    {canInspectReturns && returns.length > 0 && <section className="mt-5 space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">Customer returns · inspection & replacements</h3>
      {returns.map(returnRecord => <article key={returnRecord.return_id} className="space-y-3 rounded-lg border p-3 text-xs">
        <div className="flex flex-wrap justify-between gap-2">
          <p className="font-semibold">{returnRecord.rma_number} · Credit note {returnRecord.credit_note_number} · {returnRecord.reason}</p>
          <span className="text-slate-500">{new Date(returnRecord.created_at).toLocaleDateString()}</span>
        </div>
        {returnRecord.lines.map(line => <div key={line.return_line_id} className="rounded-md bg-slate-50 p-3">
          <p className="font-semibold">{line.stock_name} · {line.returned_quantity} returned</p>
          {line.inspection ? <p className="mt-1 text-slate-600">Inspected · Saleable {line.inspection.saleable_quantity} · Quarantine {line.inspection.quarantine_quantity} · Write-off {line.inspection.write_off_quantity}</p> : <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            act("main_workspace_inspect_fulfilment_return_line", {
              p_return_line_id: line.return_line_id,
              p_saleable_quantity: values.get("saleable"),
              p_quarantine_quantity: values.get("quarantine"),
              p_write_off_quantity: values.get("writeoff"),
              p_notes: values.get("notes"),
            });
          }}>
            <label>Saleable<input className={field} name="saleable" type="number" min="0" step="0.000001" defaultValue="0" required /></label>
            <label>Quarantine<input className={field} name="quarantine" type="number" min="0" step="0.000001" defaultValue="0" required /></label>
            <label>Write-off<input className={field} name="writeoff" type="number" min="0" step="0.000001" defaultValue="0" required /></label>
            <label>Inspection notes<input className={field} name="notes" minLength={3} maxLength={500} required /></label>
            <button className={button} disabled={busy}>Save inspection</button>
          </form>}
        </div>)}
        {returnRecord.replacement ? <p className="font-semibold text-emerald-800">Replacement fulfilment created · {returnRecord.replacement.fulfilment_id}</p> :
          returnRecord.lines.every(line => line.inspection) && canClose && <form className="grid gap-2 border-t pt-3 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const replacementLines = returnRecord.lines.map(line => ({
              stock_id: line.stock_id,
              quantity: values.get("qty:" + line.return_line_id),
            })).filter(line => Number(line.quantity) > 0);
            if (!replacementLines.length) { setError("Enter at least one replacement quantity."); return; }
            act("main_workspace_create_return_replacement", {
              p_return_id: returnRecord.return_id,
              p_warehouse_id: values.get("warehouse"),
              p_lines: replacementLines,
            }, true);
          }}>
            <label>Replacement warehouse<select name="warehouse" className={field} required defaultValue=""><option value="">Choose warehouse</option>{warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label>
            {returnRecord.lines.map(line => <label key={line.return_line_id}>Replacement quantity · {line.stock_name}<input className={field} name={"qty:" + line.return_line_id} type="number" min="0" max={line.returned_quantity} step="0.000001" defaultValue="0" /></label>)}
            <button className={button} disabled={busy}>Create linked replacement fulfilment</button>
          </form>}
      </article>)}
    </section>}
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
