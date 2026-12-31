import { formatMoney } from "@/lib/currency";
import WorkspaceInventoryCounts from "@/components/workspace/WorkspaceInventoryCounts";
import WorkspaceSerialTraceability from "@/components/workspace/WorkspaceSerialTraceability";
import WorkspaceBatchQualityControls from "@/components/workspace/WorkspaceBatchQualityControls";
import WorkspaceWarehouseLogistics from "@/components/workspace/WorkspaceWarehouseLogistics";
import WorkspaceInventoryIntelligence from "@/components/workspace/WorkspaceInventoryIntelligence";
import WorkspaceSupplierPurchaseReturns from "@/components/workspace/WorkspaceSupplierPurchaseReturns";
import WorkspaceProcurementGovernance from "@/components/workspace/WorkspaceProcurementGovernance";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/api/backendClient";
import { ArrowLeftRight, ClipboardList, History, Plus, RefreshCw, Warehouse as WarehouseIcon, Sparkles } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700";
const newKey = () => crypto.randomUUID();
const localDate = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };

export default function IndiaPart4Tab({ user, initialSub }) {
  const [workspaceId,setWorkspaceId]=useState("");
  const workspaceUser=useMemo(()=>({...user,workspace_id:workspaceId}),[user,workspaceId]);
  const [tab,setTab]=useState("warehouses");
  useEffect(()=>{setTab(initialSub==="purchasing"?"purchasing":"warehouses");},[initialSub]);
  const [warehouses,setWarehouses]=useState([]);
  const [stock,setStock]=useState([]);
  const [suppliers,setSuppliers]=useState([]);
  const [supplierLoading,setSupplierLoading]=useState(false);
  const [orders,setOrders]=useState([]);
  const [orderItems,setOrderItems]=useState([]);
  const [movements,setMovements]=useState([]);
  const [batches,setBatches]=useState([]);
  const [transfers,setTransfers]=useState([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [warehouseForm,setWarehouseForm]=useState({code:"",name:""});
  const [po,setPo]=useState({supplierId:"",supplier:"",reference:"",expected:"",notes:"",items:[{stockId:"",quantity:"1",unitCost:""}]});
  const [purchaseOrderKey,setPurchaseOrderKey]=useState(newKey());
  const [receipt,setReceipt]=useState({orderId:"",warehouseId:"",items:[{itemId:"",quantity:"",batch:"",expiry:""}]});
  const [transfer,setTransfer]=useState({stockId:"",warehouseId:"",quantity:""});
  const [receiptKey,setReceiptKey]=useState(newKey());
  const [transferKey,setTransferKey]=useState(newKey());
  const [showWarehouseForm,setShowWarehouseForm]=useState(false);
  const [showOrderForm,setShowOrderForm]=useState(false);
  const [showReceiptForm,setShowReceiptForm]=useState(false);
  const [showTransferForm,setShowTransferForm]=useState(false);
  const [movementQuery,setMovementQuery]=useState("");
  const [movementType,setMovementType]=useState("all");
  const [movementFrom,setMovementFrom]=useState("");
  const [movementTo,setMovementTo]=useState("");

  const refresh = useCallback(async () => {
    if (!workspaceId) return;
    const tables=["warehouses","stock","purchase_orders","purchase_order_items","stock_movements","stock_transfers","inventory_batches"];
    const results=await Promise.all(tables.map(async (table)=>{
      const orderColumn=table==="purchase_order_items"?"id":"created_at";
      const rows=[];
      for(let offset=0;;offset+=1000){
        const {data,error}=await supabase.from(table).select("*").eq("workspace_id",workspaceId)
          .order(orderColumn,{ascending:table==="purchase_order_items"})
          .range(offset,offset+999);
        if(error) throw error;
        rows.push(...(data||[]));
        if(!data||data.length<1000) break;
      }
      return [table,rows];
    }));
    const m=Object.fromEntries(results);
    setWarehouses(m.warehouses);setStock(m.stock);setOrders(m.purchase_orders);
    setOrderItems(m.purchase_order_items);setMovements(m.stock_movements);setTransfers(m.stock_transfers);setBatches(m.inventory_batches);
  },[workspaceId]);

  useEffect(()=>{
    let active=true;
    (async()=>{
      if(!user?.id) return;
      const {data,error}=await supabase.from("profiles").select("workspace_id").eq("id",user.id).single();
      if(error) throw error;
      if(active) setWorkspaceId(data.workspace_id);
    })().catch(e=>{if(active)setError(e.message||"Could not load workspace.");});
    return ()=>{active=false;};
  },[user?.id]);
  useEffect(()=>{refresh().catch(e=>setError(e.message||"Could not load warehouse records."));},[refresh]);

  useEffect(()=>{
    if(!workspaceId) return;
    let active=true;
    setSupplierLoading(true);
    supabase.functions.invoke("workspace-supplier-portal",{body:{action:"purchase.directory"}})
      .then(({data,error})=>{
        if(error) throw error;
        if(!data?.ok) throw new Error(data?.error||"Could not load approved suppliers.");
        if(active) setSuppliers(data.suppliers||[]);
      })
      .catch(e=>{if(active)setError(e.message||"Could not load approved suppliers.");})
      .finally(()=>{if(active)setSupplierLoading(false);});
    return ()=>{active=false;};
  },[workspaceId]);

  const productName=useCallback((id)=>{const item=stock.find(x=>x.id===id);return item ? `${item.name}${item.variant_label ? " · "+item.variant_label : ""}` : "Stock item";},[stock]);
  const openItems=orderItems.filter(x=>x.purchase_order_id===receipt.orderId && Number(x.quantity_received)<Number(x.quantity_ordered));
  const selectedStock=stock.find(x=>x.id===transfer.stockId);

  const run=async(fn,success)=>{
    setBusy(true);setError("");setNotice("");
    try{await fn();setNotice(success);try{await refresh();}catch{setError("Saved, but the latest records could not be refreshed. Tap Refresh.");}return true;}
    catch(e){setError(e.message||"The operation could not be completed.");return false;}
    finally{setBusy(false);}
  };

  const addWarehouse=(e)=>{
    e.preventDefault();
    return run(async()=>{
      const {error}=await supabase.from("warehouses").insert({workspace_id:workspaceId,code:warehouseForm.code.trim().toUpperCase(),name:warehouseForm.name.trim(),is_default:false});
      if(error) throw error;
      setWarehouseForm({code:"",name:""});
    },"Warehouse created.");
  };

  const updatePoLine=(index,patch)=>setPo(current=>({...current,items:current.items.map((item,i)=>i===index?{...item,...patch}:item)}));
  const poTotal=useMemo(()=>po.items.reduce((sum,item)=>sum+(Number(item.quantity)||0)*(Number(item.unitCost)||0),0),[po.items]);
  const createOrder=(e)=>{
    e.preventDefault();
    return run(async()=>{
      const supplier=suppliers.find(item=>item.id===po.supplierId);
      if(!supplier) throw new Error("Choose an approved supplier.");
      const items=po.items.map(item=>({
        stock_id:item.stockId,
        quantity_ordered:Number(item.quantity),
        unit_cost:Number(item.unitCost),
      }));
      if(po.items.some(item=>!item.stockId||!String(item.quantity).trim()||!String(item.unitCost).trim())
        ||items.some(item=>!item.stock_id||!Number.isFinite(item.quantity_ordered)||item.quantity_ordered<=0||!Number.isFinite(item.unit_cost)||item.unit_cost<0))
        throw new Error("Complete every product line with a valid quantity and unit cost.");
      const {data,error}=await supabase.rpc("india_part4_create_purchase_order",{
        p_supplier_name:supplier.supplier_name,
        p_items:items,
        p_supplier_reference:po.reference.trim()||null,
        p_expected_date:po.expected||null,
        p_notes:po.notes.trim()||null,
        p_supplier_id:supplier.id,
        p_idempotency_key:purchaseOrderKey,
      });
      if(error) throw error;
      if(!data?.ok) throw new Error(data?.reason||"Purchase order could not be created.");
      setPo({supplierId:"",supplier:"",reference:"",expected:"",notes:"",items:[{stockId:"",quantity:"1",unitCost:""}]});
      setPurchaseOrderKey(newKey());
    },"Purchase order created with "+po.items.length+" line(s).");
  };

  const receiveGoods=(e)=>{
    e.preventDefault();
    return run(async()=>{
      const items=receipt.items.map(item=>({
        purchase_order_item_id:item.itemId,
        quantity:Number(item.quantity),
        batch_number:item.batch.trim()||null,
        expires_on:item.expiry||null,
      }));
      if(!receipt.orderId||!receipt.warehouseId||receipt.items.some(item=>!item.itemId||!String(item.quantity).trim())
        ||items.some(item=>!Number.isFinite(item.quantity)||item.quantity<=0))
        throw new Error("Choose an order, warehouse and valid quantity for every receipt line.");
      const {data,error}=await supabase.rpc("india_part4_receive_purchase_order",{
        p_purchase_order_id:receipt.orderId,p_warehouse_id:receipt.warehouseId,p_idempotency_key:receiptKey,p_items:items,
      });
      if(error) throw error;
      if(!data?.ok) throw new Error(data?.reason||"Goods receipt failed.");
      setReceiptKey(newKey());
      setReceipt({...receipt,items:[{itemId:"",quantity:"",batch:"",expiry:""}]});
    },"Goods receipt recorded for "+receipt.items.length+" line(s).");
  };

  const moveStock=(e)=>{
    e.preventDefault();
    return run(async()=>{
      const {data,error}=await supabase.rpc("india_part4_transfer_stock",{
        p_stock_id:transfer.stockId,p_to_warehouse_id:transfer.warehouseId,
        p_quantity:Number(transfer.quantity),p_idempotency_key:transferKey,
      });
      if(error) throw error;
      if(!data?.ok) throw new Error(data?.reason||"Stock transfer failed.");
      setTransferKey(newKey());
      setTransfer({stockId:"",warehouseId:"",quantity:""});
    },"Stock transferred. Both warehouse movements were recorded.");
  };

  const useReorderSuggestion=(item)=>{
    setPo(current=>({...current,supplierId:"",supplier:"",reference:"",expected:"",notes:"",items:[{stockId:item.id,quantity:String(item.suggested),unitCost:String(item.purchase_cost||"") }]}));
    setTab("purchasing");
    setShowOrderForm(true);
  };

  const valuation=useMemo(()=>stock.reduce((sum,row)=>sum+Number(row.quantity||0)*Number(row.purchase_cost||0),0),[stock]);
  const movementTypes=useMemo(()=>[...new Set(movements.map(item=>item.movement_type).filter(Boolean))].sort(),[movements]);
  const filteredMovements=useMemo(()=>movements.filter(item=>{
    const name=productName(item.stock_id).toLowerCase();
    const day=String(item.created_at||"").slice(0,10);
    return name.includes(movementQuery.trim().toLowerCase())
      && (movementType==="all"||item.movement_type===movementType)
      && (!movementFrom||day>=movementFrom)
      && (!movementTo||day<=movementTo);
  }).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)),[movements,movementQuery,movementType,movementFrom,movementTo,productName]);
  const tabs=[["warehouses","Stock & warehouses",WarehouseIcon],["transfers","Transfers",ArrowLeftRight],["counts","Stock counts",ClipboardList],["traceability","Serials & batches",ClipboardList],["logistics","Warehouse logistics",WarehouseIcon],["purchasing","Purchase orders",ClipboardList],["returns","Supplier returns",ClipboardList],["governance","Procurement controls",ClipboardList],["intelligence","Intelligence",Sparkles],["history","Movement history",History]];

  return <div className="space-y-5">
    <div className="overflow-hidden rounded-2xl border border-[#E7E2F2] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8B7AAE]">Plivex workspace / Inventory</p><h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Inventory & procurement</h2><p className="mt-1 text-xs text-slate-500 sm:text-sm">Stock, warehouses, transfers and purchasing in one connected workspace.</p></div>
        <button type="button" className={secondary+" inline-flex items-center gap-2"} onClick={()=>refresh().catch(e=>setError(e.message))}><RefreshCw className="h-4 w-4"/>Refresh data</button>
      </div>
      <nav aria-label="Inventory workspace sections" className="flex gap-1 overflow-x-auto border-t border-slate-100 px-2 pt-2 sm:px-4">
        {tabs.map(([id,label,Icon])=><button key={id} type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${tab===id?"border-[#1749D8] text-[#1749D8]":"border-transparent text-slate-500 hover:border-blue-200 hover:text-slate-800"}`}><Icon className="h-4 w-4"/>{label}</button>)}
      </nav>
    </div>
    <div className="rounded-xl border border-[#E7E2F2] bg-white px-4 py-3">
      <div className="grid grid-cols-2 gap-y-3 sm:grid-cols-3 sm:divide-x sm:divide-slate-100">
        <div className="pr-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Stock items</p><p className="mt-1 text-xl font-bold text-slate-900">{stock.length}</p></div>
        <div className="sm:px-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Warehouses</p><p className="mt-1 text-xl font-bold text-slate-900">{warehouses.length}</p></div>
        <div className="sm:pl-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Stock valuation*</p><p className="mt-1 text-xl font-bold text-[#1749D8]">{formatMoney(valuation, user?.currency_code || "INR", user?.locale_code)}</p></div>
      </div>
      <p className="mt-2 text-[10px] text-slate-400">*Indicative value using the current stock purchase-cost field.</p>
    </div>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {tab==="counts"&&<WorkspaceInventoryCounts user={workspaceUser} warehouses={warehouses} stock={stock}/>}
    {tab==="logistics"&&<WorkspaceWarehouseLogistics user={workspaceUser} warehouses={warehouses} stock={stock}/>}
    {tab==="traceability"&&<div className="space-y-4"><WorkspaceSerialTraceability/><WorkspaceBatchQualityControls user={workspaceUser}/></div>}
    {tab==="intelligence"&&<WorkspaceInventoryIntelligence stock={stock} movements={movements} orders={orders} orderItems={orderItems} suppliers={suppliers} user={workspaceUser} onUseReorderSuggestion={useReorderSuggestion} />}

    {tab==="returns"&&<WorkspaceSupplierPurchaseReturns user={workspaceUser}/>}
    {tab==="governance"&&<WorkspaceProcurementGovernance user={workspaceUser}/>}

    {tab==="purchasing"&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-bold text-slate-900">Purchase order register</h3><p className="text-xs text-slate-500">Supplier commitments, partial receipts and incoming stock.</p></div><div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={()=>setShowReceiptForm(v=>!v)}>Receive goods</button><button type="button" className={primary+" inline-flex items-center gap-2"} onClick={()=>setShowOrderForm(v=>!v)}><Plus className="h-4 w-4"/>{showOrderForm?"Close form":"New purchase order"}</button></div></div>
      {showOrderForm&&<form onSubmit={async e=>{if(await createOrder(e))setShowOrderForm(false);}} className="space-y-4 rounded-xl border border-blue-100 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-semibold text-slate-600">Approved supplier
            <select required className={field+" mt-1"} value={po.supplierId} onChange={e=>{const supplier=suppliers.find(item=>item.id===e.target.value);setPo(current=>({...current,supplierId:e.target.value,supplier:supplier?.supplier_name||""}));}}>
              <option value="">{supplierLoading?"Loading suppliers…":"Select approved supplier"}</option>
              {suppliers.map(s=><option key={s.id} value={s.id}>{s.supplier_name} · {s.contact_email}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">Supplier reference
            <input maxLength={200} className={field+" mt-1"} placeholder="Supplier quote / reference" value={po.reference} onChange={e=>setPo(current=>({...current,reference:e.target.value}))}/>
          </label>
          <label className="text-xs font-semibold text-slate-600">Expected delivery
            <input type="date" min={localDate()} className={field+" mt-1"} value={po.expected} onChange={e=>setPo(current=>({...current,expected:e.target.value}))}/>
          </label>
        </div>
        {!supplierLoading&&!suppliers.length&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No approved suppliers are available yet. Complete supplier onboarding and approve a supplier before creating a purchase order.
          <a href="/platform/operations/supplier-portal"
            className="mt-2 flex min-h-11 w-fit max-w-full items-center rounded-lg border border-amber-300 bg-white px-3 py-2 font-semibold text-amber-950 underline underline-offset-2 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            Open supplier management
          </a>
        </p>}
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-3">
            <div><h4 className="text-sm font-bold text-slate-900">Order items</h4><p className="text-xs text-slate-500">Add products, quantities and agreed unit costs.</p></div>
            <button type="button" className={secondary+" inline-flex items-center gap-1"} onClick={()=>setPo(current=>({...current,items:[...current.items,{stockId:"",quantity:"1",unitCost:""}]}))}><Plus className="h-4 w-4"/>Add line</button>
          </div>
          <div className="space-y-3 p-3">
            {po.items.map((item,index)=><div key={index} className="grid gap-2 rounded-lg border border-slate-100 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(100px,1fr)_minmax(120px,1fr)_auto] sm:items-end">
              <label className="text-[11px] font-semibold text-slate-500">Product
                <select required className={field+" mt-1"} value={item.stockId} onChange={e=>updatePoLine(index,{stockId:e.target.value})}>
                  <option value="">Select stock item</option>{stock.map(product=><option key={product.id} value={product.id}>{product.name} · {product.sku||"No SKU"}</option>)}
                </select>
              </label>
              <label className="text-[11px] font-semibold text-slate-500">Quantity
                <input required type="number" min="0.0001" max="999999999999" step="0.0001" className={field+" mt-1"} value={item.quantity} onChange={e=>updatePoLine(index,{quantity:e.target.value})}/>
              </label>
              <label className="text-[11px] font-semibold text-slate-500">Unit cost ({user?.currency_code||"INR"})
                <input required type="number" min="0" max="999999999999" step="0.0001" className={field+" mt-1"} value={item.unitCost} onChange={e=>updatePoLine(index,{unitCost:e.target.value})}/>
              </label>
              <button type="button" aria-label={"Remove item "+(index+1)} disabled={po.items.length===1} onClick={()=>setPo(current=>({...current,items:current.items.filter((_,i)=>i!==index)}))} className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-500 disabled:opacity-30">Remove</button>
              <p className="text-xs text-slate-500 sm:col-span-4">Line total: <strong className="text-slate-800">{formatMoney((Number(item.quantity)||0)*(Number(item.unitCost)||0),user?.currency_code||"INR",user?.locale_code)}</strong></p>
            </div>)}
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-3"><span className="text-sm font-semibold text-slate-600">{po.items.length} line(s)</span><span className="text-sm font-bold text-slate-900">Order total: {formatMoney(poTotal,user?.currency_code||"INR",user?.locale_code)}</span></div>
        </div>
        <label className="block text-xs font-semibold text-slate-600">Internal notes
          <textarea rows="2" maxLength="1000" className={field+" mt-1"} value={po.notes} onChange={e=>setPo(current=>({...current,notes:e.target.value}))} placeholder="Delivery instructions or purchasing notes"/>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Only approved suppliers can be selected. PO submissions are protected against duplicate retries.</p><button disabled={busy||!stock.length||!suppliers.length||supplierLoading} className={primary}>Create purchase order</button></div>
      </form>}
      {showReceiptForm&&<form onSubmit={async e=>{if(await receiveGoods(e))setShowReceiptForm(false);}} className="space-y-4 rounded-xl border border-emerald-100 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-600">Purchase order
            <select required className={field+" mt-1"} value={receipt.orderId} onChange={e=>setReceipt(current=>({...current,orderId:e.target.value,items:[{itemId:"",quantity:"",batch:"",expiry:""}]}))}>
              <option value="">Select order</option>{orders.filter(o=>["ordered","partially_received"].includes(o.status)).map(o=><option key={o.id} value={o.id}>{o.supplier_name} · {o.status.replaceAll("_"," ")}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">Receiving warehouse
            <select required className={field+" mt-1"} value={receipt.warehouseId} onChange={e=>setReceipt(current=>({...current,warehouseId:e.target.value}))}>
              <option value="">Select warehouse</option>{warehouses.filter(w=>w.is_active).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-bold text-slate-900">Goods received lines</h4><p className="text-xs text-slate-500">Record several products in one goods receipt. Over-receipt is blocked by the server.</p></div><button type="button" disabled={openItems.length<=receipt.items.filter(item=>item.itemId).length} className={secondary+" inline-flex items-center gap-1"} onClick={()=>setReceipt(current=>({...current,items:[...current.items,{itemId:"",quantity:"",batch:"",expiry:""}]}))}><Plus className="h-4 w-4"/>Add line</button></div>
        {receipt.items.map((item,index)=>{
          const remainingItems=openItems.filter(candidate=>!receipt.items.some((selected,i)=>i!==index&&selected.itemId===candidate.id));
          const selectedLine=orderItems.find(line=>line.id===item.itemId);
          const remaining=selectedLine?Number(selectedLine.quantity_ordered)-Number(selectedLine.quantity_received):undefined;
          return <div key={index} className="grid gap-2 rounded-lg border border-slate-100 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(100px,1fr)_minmax(130px,1fr)_minmax(130px,1fr)_auto]">
            <label className="text-[11px] font-semibold text-slate-500">Purchase order item
              <select required className={field+" mt-1"} value={item.itemId} onChange={e=>setReceipt(current=>({...current,items:current.items.map((line,i)=>i===index?{...line,itemId:e.target.value,quantity:""}:line)}))}>
                <option value="">Select item</option>{remainingItems.map(line=><option key={line.id} value={line.id}>{productName(line.stock_id)} · remaining {(Number(line.quantity_ordered)-Number(line.quantity_received)).toFixed(4)}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-slate-500">Received quantity
              <input required type="number" min="0.0001" max={remaining} step="0.0001" className={field+" mt-1"} value={item.quantity} onChange={e=>setReceipt(current=>({...current,items:current.items.map((line,i)=>i===index?{...line,quantity:e.target.value}:line)}))}/>
            </label>
            <label className="text-[11px] font-semibold text-slate-500">Batch / lot
              <input className={field+" mt-1"} maxLength={100} value={item.batch} onChange={e=>setReceipt(current=>({...current,items:current.items.map((line,i)=>i===index?{...line,batch:e.target.value}:line)}))} placeholder="Optional batch"/>
            </label>
            <label className="text-[11px] font-semibold text-slate-500">Expiry date
              <input type="date" className={field+" mt-1"} value={item.expiry} onChange={e=>setReceipt(current=>({...current,items:current.items.map((line,i)=>i===index?{...line,expiry:e.target.value}:line)}))}/>
            </label>
            <button type="button" aria-label={"Remove receipt line "+(index+1)} disabled={receipt.items.length===1} className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-500 disabled:opacity-30" onClick={()=>setReceipt(current=>({...current,items:current.items.filter((_,i)=>i!==index)}))}>Remove</button>
          </div>;
        })}
        <button disabled={busy||!openItems.length||!warehouses.length||!receipt.orderId} className={primary}>Confirm goods receipt</button>
      </form>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[820px] text-sm"><thead className="bg-[#F5F8FF] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Supplier","Order date","Expected","Lines","Order value","Status"].map(x=><th key={x} className="px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{orders.map(o=>{const lines=orderItems.filter(item=>item.purchase_order_id===o.id);const total=lines.reduce((sum,item)=>sum+Number(item.quantity_ordered||0)*Number(item.unit_cost||0),0);return <tr key={o.id} className="hover:bg-blue-50/30"><td className="px-4 py-3 font-semibold">{o.supplier_name}<span className="block text-[10px] font-normal text-slate-400">{o.supplier_reference||"No supplier reference"}</span></td><td className="whitespace-nowrap px-4 py-3 text-slate-500">{o.order_date}</td><td className="px-4 py-3">{o.expected_date||"—"}</td><td className="px-4 py-3 tabular-nums">{lines.length}</td><td className="whitespace-nowrap px-4 py-3 font-semibold">{formatMoney(total,user?.currency_code||"INR",user?.locale_code)}</td><td className="px-4 py-3 capitalize">{o.status.replaceAll("_"," ")}</td></tr>;})}</tbody></table>{!orders.length&&<p className="p-8 text-center text-sm text-slate-500">No purchase orders yet. Create an order to track incoming stock.</p>}</div>
    </>}

    {tab==="warehouses"&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-bold text-slate-900">Warehouse locations</h3><p className="text-xs text-slate-500">Manage locations and review stock held at each one.</p></div><button type="button" className={primary+" inline-flex items-center gap-2"} onClick={()=>setShowWarehouseForm(v=>!v)}><Plus className="h-4 w-4"/>{showWarehouseForm?"Close form":"Add warehouse"}</button></div>
      {showWarehouseForm&&<form onSubmit={async e=>{if(await addWarehouse(e))setShowWarehouseForm(false);}} className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:grid-cols-3">
        <input required className={field} placeholder="Warehouse code" value={warehouseForm.code} onChange={e=>setWarehouseForm({...warehouseForm,code:e.target.value})}/>
        <input required className={field} placeholder="Warehouse name" value={warehouseForm.name} onChange={e=>setWarehouseForm({...warehouseForm,name:e.target.value})}/>
        <button disabled={busy} className={primary}>Save warehouse</button>
      </form>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[620px] text-sm"><thead className="bg-[#F5F8FF] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Warehouse","Code","Stock lines","Status","Default"].map(x=><th key={x} className="px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{warehouses.map(w=><tr key={w.id} className="hover:bg-blue-50/30"><td className="px-4 py-3 font-semibold">{w.name}</td><td className="px-4 py-3 text-slate-500">{w.code}</td><td className="px-4 py-3 tabular-nums">{stock.filter(item=>item.warehouse_id===w.id).length}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${w.is_active?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-500"}`}>{w.is_active?"Active":"Inactive"}</span></td><td className="px-4 py-3 text-slate-500">{w.is_default?"Default":"—"}</td></tr>)}</tbody></table>{!warehouses.length&&<p className="p-8 text-center text-sm text-slate-500">No warehouse locations yet. Add your first warehouse to start tracking stock by location.</p>}</div>
      <div><div className="mb-2 flex items-end justify-between gap-3"><div><h3 className="text-base font-bold text-slate-900">Stock by location</h3><p className="text-xs text-slate-500">Current quantities, SKU details and reorder thresholds.</p></div><span className="text-xs text-slate-400">{stock.length} lines</span></div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[680px] text-sm"><thead className="bg-[#F5F8FF] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Item","Warehouse","Quantity","Low-stock level","Status"].map(x=><th key={x} className="px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{stock.map(item=>{const low=Number(item.quantity||0)<=Number(item.low_stock||0);return <tr key={item.id} className="hover:bg-blue-50/30"><td className="px-4 py-3 font-semibold">{item.name}{item.variant_label?<span className="ml-1 text-xs font-normal text-blue-700">· {item.variant_label}</span>:null}{item.barcode?<span className="block text-xs font-normal text-slate-400">{item.barcode}</span>:null}</td><td className="px-4 py-3 text-slate-500">{warehouses.find(w=>w.id===item.warehouse_id)?.name||"—"}</td><td className="px-4 py-3 font-semibold tabular-nums">{item.quantity} {item.unit||""}</td><td className="px-4 py-3 text-slate-500 tabular-nums">{item.low_stock}</td><td className="px-4 py-3">{low?<span className="rounded-full bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700">Reorder</span>:<span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">Healthy</span>}</td></tr>;})}</tbody></table>{!stock.length&&<p className="p-8 text-center text-sm text-slate-500">Stock records will appear here as products are added and received.</p>}</div>
      </div>
    </>}

    {tab==="transfers"&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-bold text-slate-900">Stock transfer register</h3><p className="text-xs text-slate-500">Move stock between warehouse locations with a recorded source and destination.</p></div><button type="button" className={primary+" inline-flex items-center gap-2"} onClick={()=>setShowTransferForm(v=>!v)}><Plus className="h-4 w-4"/>{showTransferForm?"Close form":"New transfer"}</button></div>
      {showTransferForm&&<form onSubmit={async e=>{if(await moveStock(e))setShowTransferForm(false);}} className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:grid-cols-3">
        <select required className={field} value={transfer.stockId} onChange={e=>setTransfer({...transfer,stockId:e.target.value})}><option value="">Select source stock</option>{stock.filter(s=>Number(s.quantity)>0).map(s=><option key={s.id} value={s.id}>{s.name} · {warehouses.find(w=>w.id===s.warehouse_id)?.name} · {s.quantity}</option>)}</select>
        <select required className={field} value={transfer.warehouseId} onChange={e=>setTransfer({...transfer,warehouseId:e.target.value})}><option value="">Destination warehouse</option>{warehouses.filter(w=>w.is_active&&w.id!==selectedStock?.warehouse_id).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <input required type="number" min="0.0001" max={selectedStock?.quantity||undefined} step="0.0001" className={field} placeholder="Quantity to transfer" value={transfer.quantity} onChange={e=>setTransfer({...transfer,quantity:e.target.value})}/>
        <button disabled={busy||!selectedStock||!transfer.warehouseId} className={primary+" sm:col-span-3"}>Confirm stock transfer</button>
      </form>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[620px] text-sm"><thead className="bg-[#F5F8FF] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Date","From","To","Reference"].map(x=><th key={x} className="px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{transfers.map(t=><tr key={t.id} className="hover:bg-blue-50/30"><td className="whitespace-nowrap px-4 py-3 text-slate-500">{new Date(t.created_at).toLocaleString()}</td><td className="px-4 py-3 font-medium">{warehouses.find(w=>w.id===t.from_warehouse_id)?.name||"—"}</td><td className="px-4 py-3 font-medium">{warehouses.find(w=>w.id===t.to_warehouse_id)?.name||"—"}</td><td className="px-4 py-3 font-mono text-xs text-slate-400">{t.id.slice(0,8)}</td></tr>)}</tbody></table>{!transfers.length&&<p className="p-8 text-center text-sm text-slate-500">No transfers recorded yet.</p>}</div>
    </>}

    {tab==="history"&&<>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <label className="min-w-[190px] flex-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Search movement<input className={field+" mt-1"} value={movementQuery} onChange={e=>setMovementQuery(e.target.value)} placeholder="Product, SKU or reference"/></label>
        <label className="min-w-[150px] text-[10px] font-semibold uppercase tracking-wide text-slate-400">Movement type<select className={field+" mt-1"} value={movementType} onChange={e=>setMovementType(e.target.value)}><option value="all">All types</option>{movementTypes.map(type=><option key={type} value={type}>{type.replaceAll("_"," ")}</option>)}</select></label>
        <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">From<input type="date" className={field+" mt-1"} value={movementFrom} onChange={e=>setMovementFrom(e.target.value)}/></label>
        <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">To<input type="date" className={field+" mt-1"} value={movementTo} onChange={e=>setMovementTo(e.target.value)}/></label>
        <button type="button" className={secondary} onClick={()=>{setMovementQuery("");setMovementType("all");setMovementFrom("");setMovementTo("");}}>Clear filters</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><h3 className="text-sm font-bold">Stock movement ledger</h3><p className="text-xs text-slate-500">Chronological, read-only record of inventory changes.</p></div><span className="text-xs font-semibold text-slate-500">{filteredMovements.length} records</span></div><table className="w-full min-w-[720px] text-sm"><thead className="bg-[#F5F8FF] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Date & time","Item","Warehouse","Movement","Change","Reference"].map(x=><th key={x} className="whitespace-nowrap px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filteredMovements.map(m=><tr key={m.id} className="hover:bg-blue-50/30"><td className="whitespace-nowrap px-4 py-3 text-slate-500">{new Date(m.created_at).toLocaleString()}</td><td className="px-4 py-3 font-semibold">{productName(m.stock_id)}</td><td className="px-4 py-3">{warehouses.find(w=>w.id===m.warehouse_id)?.name||"—"}</td><td className="px-4 py-3 capitalize">{m.movement_type.replaceAll("_"," ")}</td><td className={`px-4 py-3 font-semibold tabular-nums ${Number(m.quantity_delta)>0?"text-emerald-700":"text-rose-700"}`}>{m.quantity_delta>0?"+":""}{m.quantity_delta}</td><td className="px-4 py-3 font-mono text-xs text-slate-400">{m.reference_type||"—"}</td></tr>)}</tbody></table>{!filteredMovements.length&&<p className="p-8 text-center text-sm text-slate-500">No movements match these filters.</p>}</div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-4 py-3"><h3 className="text-sm font-bold">Batch & expiry register</h3><p className="text-xs text-slate-500">Received batches and their remaining quantities.</p></div><table className="w-full min-w-[620px] text-sm"><thead className="bg-[#F5F8FF] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Item","Warehouse","Batch","Quantity","Expiry"].map(x=><th key={x} className="px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{batches.map(b=><tr key={b.id} className="hover:bg-blue-50/30"><td className="px-4 py-3 font-medium">{productName(b.stock_id)}</td><td className="px-4 py-3">{warehouses.find(w=>w.id===b.warehouse_id)?.name||"—"}</td><td className="px-4 py-3">{b.batch_number}</td><td className="px-4 py-3 text-right tabular-nums">{b.quantity}</td><td className="px-4 py-3">{b.expires_on||"—"}</td></tr>)}</tbody></table>{!batches.length&&<p className="p-6 text-center text-sm text-slate-500">No batch records yet.</p>}</div>
    </>}
  </div>;
}
