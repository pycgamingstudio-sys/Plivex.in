import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/api/backendClient";
import { findSavedGstinRecords, parseIndianGstin } from "@/global/tax/gstin.js";
import { ArrowLeftRight, ClipboardList, FileText, History, Plus, RefreshCw, Warehouse as WarehouseIcon } from "lucide-react";

const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500";
const button = "rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50";
const blankLead = { name: "", company: "", email: "", phone: "", source: "", requirement: "", value: "", stage: "new", followUp: "" };
const blankWarehouse = { code: "", name: "", is_default: false };
const uid = () => crypto.randomUUID();
const digits = (currency) => { try { return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits; } catch { return 2; } };
const money = (minor, currency) => new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "USD" }).format(Number(minor || 0) / (10 ** digits(currency || "USD")));
const dateOnly = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const scoreLead = (lead) => Math.min(100,
  (lead.email.trim() ? 15 : 0) + (lead.phone.trim() ? 10 : 0) + (lead.company.trim() ? 10 : 0)
  + (lead.requirement.trim() ? 20 : 0) + (Number(lead.value) > 0 ? 20 : 0) + (lead.followUp ? 15 : 0)
  + (lead.source.trim() ? 10 : 0));

export default function GlobalPart4Panel({ account, initialSection = "crm" }) {
  const [section, setSection] = useState(initialSection);
  useEffect(() => {
    if (["crm", "warehouses", "transfers", "purchasing", "sales_docs", "suppliers", "traceability", "movements", "aging"].includes(initialSection)) setSection(initialSection);
  }, [initialSection]);
  const [data, setData] = useState({ leads: [], activities: [], warehouses: [], stock: [], batches: [], movements: [], transfers: [], orders: [], orderItems: [], receipts: [], receiptItems: [], products: [], suppliers: [], salesOrders: [], challans: [], notes: [], clients: [], invoices: [], serials: [] });
  const [agingData, setAgingData] = useState(null);
  const [agingAsOf, setAgingAsOf] = useState(dateOnly());
  const [lead, setLead] = useState(blankLead);
  const [warehouse, setWarehouse] = useState(blankWarehouse);
  const [activity, setActivity] = useState({ lead_id: "", activity_type: "note", body: "" });
  const [transfer, setTransfer] = useState({ from: "", to: "", product_id: "", quantity: "" });
  const [order, setOrder] = useState({ supplier_name: "", supplier_reference: "", expected_date: "", product_id: "", quantity: "1", unit_cost: "" });
  const [orderKey, setOrderKey] = useState(uid());
  const [supplierGstinLookup, setSupplierGstinLookup] = useState("");
  const [supplierPortalRows, setSupplierPortalRows] = useState([]);
  const [supplierForm, setSupplierForm] = useState({ supplier_id: "", name: "", email: "", phone: "", tax_registration_number: "" });
  const [supplierInviteUrl, setSupplierInviteUrl] = useState("");
  const [supplierInviteEmailSent, setSupplierInviteEmailSent] = useState(false);
  const [salesOrderForm,setSalesOrderForm]=useState({client_id:"",order_date:dateOnly(),expected_date:"",description:"",quantity:"1",unit_price:"",notes:""});
  const [challanForm,setChallanForm]=useState({client_id:"",sales_order_id:"",challan_date:dateOnly(),description:"",quantity:"1",product_id:"",notes:""});
  const [noteForm,setNoteForm]=useState({invoice_id:"",note_type:"credit",note_date:dateOnly(),reason:"",taxable_amount:"",tax_amount:"",notes:""});
  const [salesOrderKey,setSalesOrderKey]=useState(uid());
  const [challanKey,setChallanKey]=useState(uid());
  const [noteKey,setNoteKey]=useState(uid());
  const [receipt, setReceipt] = useState({ order_id: "", warehouse_id: "", item_id: "", quantity: "", batch_number: "", expires_on: "" });
  const [transferKey, setTransferKey] = useState(uid());
  const [receiptKey, setReceiptKey] = useState(uid());
  const [purchaseReturn, setPurchaseReturn] = useState({ receipt_id: "", receipt_item_id: "", quantity: "", supplier_name: "", reason: "" });
  const [purchaseReturnKey, setPurchaseReturnKey] = useState(uid());
  const [barcodeForm, setBarcodeForm] = useState({ product_id: "", barcode: "" });
  const [serialForm, setSerialForm] = useState({ product_id: "", warehouse_id: "", batch_id: "", serial_number: "", notes: "", idempotency_key: uid() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showWarehouseForm, setShowWarehouseForm] = useState(false);
  const [showTransferForm, setShowTransferForm] = useState(false);
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [movementQuery, setMovementQuery] = useState("");
  const [movementType, setMovementType] = useState("all");
  const [movementFrom, setMovementFrom] = useState("");
  const [movementTo, setMovementTo] = useState("");

  const call = useCallback(async (body) => {
    const { data: result, error: invokeError } = await supabase.functions.invoke("global-part4", { body: { workspace_id: account.workspace_id, ...body } });
    if (invokeError) {
      let message = invokeError.message || "Part 4 request failed.";
      try { const json = await invokeError.context?.clone?.().json(); if (json?.error) message = json.error; } catch {}
      throw new Error(message);
    }
    if (result?.error) throw new Error(result.error);
    return result;
  }, [account.workspace_id]);

  const callSupplierPortal = useCallback(async (body) => {
    const { data: result, error: invokeError } = await supabase.functions.invoke("global-supplier-portal", { body: { workspace_id: account.workspace_id, ...body } });
    if (invokeError) {
      let message = invokeError.message || "Supplier portal request failed.";
      try { const json = await invokeError.context?.clone?.().json(); if (json?.error) message = json.error; } catch {}
      throw new Error(message);
    }
    if (result?.error) throw new Error(result.error);
    return result;
  }, [account.workspace_id]);

  const loadSupplierPortal = useCallback(async () => {
    const result = await callSupplierPortal({ action: "list" });
    setSupplierPortalRows(result.records || []);
  }, [callSupplierPortal]);

  const refresh = useCallback(async () => {
    const resources = ["crm_leads", "crm_activities", "warehouses", "warehouse_stock_levels", "inventory_batches", "warehouse_stock_movements", "stock_transfers", "purchase_orders", "purchase_order_items", "purchase_receipts", "purchase_receipt_items", "suppliers", "sales_orders", "delivery_challans", "credit_debit_notes", "inventory_serials"];
    const pairs = await Promise.all(resources.map(async (resource) => {
      const result = await call({ action: "list", resource, limit: 250 });
      return [resource, result.records || []];
    }));
    const [products,clients,invoices] = await Promise.all(["products","clients","invoices"].map(table=>supabase.functions.invoke("global-business-records",{
      body:{workspace_id:account.workspace_id,table,action:"list",limit:250}
    })));
    if(products.error||clients.error||invoices.error) throw new Error("Could not load sales document references.");
    const mapped = Object.fromEntries(pairs);
    setData({
      leads: mapped.crm_leads, activities: mapped.crm_activities, warehouses: mapped.warehouses,
      stock: mapped.warehouse_stock_levels, batches: mapped.inventory_batches, movements: mapped.warehouse_stock_movements,
      transfers: mapped.stock_transfers, orders: mapped.purchase_orders, orderItems: mapped.purchase_order_items, receipts: mapped.purchase_receipts || [], receiptItems: mapped.purchase_receipt_items || [],
      products: products.data?.records || [], suppliers: mapped.suppliers || [],
      salesOrders:mapped.sales_orders||[],challans:mapped.delivery_challans||[],notes:mapped.credit_debit_notes||[],
      clients:clients.data?.records||[],invoices:invoices.data?.records||[], serials:mapped.inventory_serials||[],
    });
  }, [account.workspace_id, call]);

  useEffect(() => { refresh().catch((e) => setError(e.message)); }, [refresh]);

  const loadAging = useCallback(async () => {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData?.user?.id) throw new Error("Sign in again to view receivables and payables.");
    const { data: result, error: rpcError } = await supabase.rpc("global_get_ar_ap_aging", {
      p_user_id: authData.user.id, p_workspace_id: account.workspace_id, p_as_of: agingAsOf, p_limit: 200,
    });
    if (rpcError) throw new Error("Receivables and payables ageing could not be loaded.");
    if (!result?.ok) throw new Error(result?.reason === "forbidden" ? "Your workspace role cannot view financial ageing." : "Financial ageing is unavailable for this workspace.");
    setAgingData(result);
  }, [account.workspace_id, agingAsOf]);
  useEffect(() => {
    if (section === "aging" && ["owner", "admin", "accountant", "manager"].includes(account.role)) {
      loadAging().catch((e) => setError(e.message));
    }
  }, [section, account.role, loadAging]);
  useEffect(() => {
    if (section === "suppliers" && ["owner", "admin", "manager"].includes(account.role)) {
      loadSupplierPortal().catch((e) => setError(e.message));
    }
  }, [section, account.role, loadSupplierPortal]);

  const run = async (fn, success) => {
    setBusy(true); setError(""); setNotice("");
    try {
      await fn();
      setNotice(success);
      try { await refresh(); } catch { setError("Saved successfully, but the refreshed list could not load. Use Refresh to try again."); }
      return true;
    } catch (e) { setError(e.message || "Could not complete the operation."); return false; }
    finally { setBusy(false); }
  };

  const productMap = useMemo(() => new Map(data.products.map((p) => [p.id, p])), [data.products]);
  const selectedOrder = data.orders.find((o) => o.id === receipt.order_id);
  const supplierGstinParsed = useMemo(() => parseIndianGstin(supplierGstinLookup), [supplierGstinLookup]);
  const supplierGstinMatches = useMemo(() => findSavedGstinRecords(data.suppliers, supplierGstinLookup), [data.suppliers, supplierGstinLookup]);
  const selectedOrderItems = data.orderItems.filter((i) => i.purchase_order_id === selectedOrder?.id && Number(i.quantity_received) < Number(i.quantity_ordered));
  const activeWarehouses = data.warehouses.filter((w) => w.is_active);
  const lowStockLines = data.stock.filter((line) => Number(line.quantity || 0) <= Number(line.reorder_level || 0));
  const totalUnits = data.stock.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  const inventoryValue = data.stock.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(productMap.get(line.product_id)?.purchase_cost_minor || 0), 0);
  const movementTypes = useMemo(() => [...new Set(data.movements.map((item) => item.movement_type).filter(Boolean))].sort(), [data.movements]);
  const filteredMovements = useMemo(() => data.movements.filter((item) => {
    const product = productMap.get(item.product_id);
    const haystack = [product?.name, product?.sku, item.reference_type, item.movement_type].filter(Boolean).join(" ").toLowerCase();
    const day = String(item.created_at || "").slice(0, 10);
    return haystack.includes(movementQuery.trim().toLowerCase())
      && (movementType === "all" || item.movement_type === movementType)
      && (!movementFrom || day >= movementFrom)
      && (!movementTo || day <= movementTo);
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)), [data.movements, movementQuery, movementType, movementFrom, movementTo, productMap]);

  const saveLead = (event) => {
    event.preventDefault();
    const valueMinor = Math.round(Number(lead.value || 0) * (10 ** digits(account.currency_code)));
    run(async () => {
      await call({ action: "mutate", operation: "create_lead", values: {
        name: lead.name.trim(), company: lead.company.trim() || null, email: lead.email.trim() || null,
        phone: lead.phone.trim() || null, source: lead.source.trim() || null, requirement: lead.requirement.trim() || null,
        estimated_value_minor: valueMinor, stage: lead.stage, score: scoreLead(lead),
        next_follow_up_at: lead.followUp ? new Date(lead.followUp + "T12:00:00").toISOString() : null,
      }});
      setLead(blankLead);
    }, "Lead saved with an automatic qualification score.");
  };

  const updateLead = (leadId, values) => run(async () => {
    await call({ action: "mutate", operation: "update_lead", values: { lead_id: leadId, ...values } });
  }, "Lead pipeline updated.");

  const saveWarehouse = (event) => {
    event.preventDefault();
    return run(async () => {
      await call({ action: "mutate", operation: "create_warehouse", values: { ...warehouse, code: warehouse.code.trim().toUpperCase(), name: warehouse.name.trim() } });
      setWarehouse(blankWarehouse);
    }, "Warehouse created.");
  };

  const saveActivity = (event) => {
    event.preventDefault();
    run(async () => {
      await call({ action: "mutate", operation: "add_lead_activity", values: activity });
      setActivity({ lead_id: activity.lead_id, activity_type: "note", body: "" });
    }, "CRM activity added.");
  };

  const saveTransfer = (event) => {
    event.preventDefault();
    return run(async () => {
      await call({ action: "transfer", from_warehouse_id: transfer.from, to_warehouse_id: transfer.to,
        idempotency_key: transferKey, items: [{ product_id: transfer.product_id, quantity: Number(transfer.quantity) }] });
      setTransferKey(uid());
      setTransfer({ from: "", to: "", product_id: "", quantity: "" });
    }, "Stock transfer completed and ledger updated.");
  };

  const saveOrder = (event) => {
    event.preventDefault();
    const minor = Math.round(Number(order.unit_cost || 0) * (10 ** digits(account.currency_code)));
    return run(async () => {
      await call({ action: "mutate", operation: "create_purchase_order", values: {
        supplier_name: order.supplier_name.trim(), supplier_reference: order.supplier_reference.trim() || null,
        currency_code: account.currency_code, order_date: dateOnly(), expected_date: order.expected_date || null,
        idempotency_key: orderKey,
        items: [{ product_id: order.product_id, quantity_ordered: Number(order.quantity), unit_cost_minor: minor }],
      }});
      setOrder({ supplier_name: "", supplier_reference: "", expected_date: "", product_id: "", quantity: "1", unit_cost: "" });
      setOrderKey(uid());
      setSupplierGstinLookup("");
    }, "Purchase order created.");
  };

  const receiveOrder = (event) => {
    event.preventDefault();
    const item = selectedOrderItems.find((i) => i.id === receipt.item_id);
    if (!item) { setError("Select an outstanding purchase-order item."); return; }
    return run(async () => {
      await call({ action: "mutate", operation: "receive_purchase_order", values: {
        purchase_order_id: receipt.order_id, warehouse_id: receipt.warehouse_id, idempotency_key: receiptKey,
        items: [{ purchase_order_item_id: item.id, quantity: Number(receipt.quantity),
          batch_number: receipt.batch_number.trim() || null, expires_on: receipt.expires_on || null }],
      }});
      setReceiptKey(uid());
      setReceipt({ order_id: receipt.order_id, warehouse_id: receipt.warehouse_id, item_id: "", quantity: "", batch_number: "", expires_on: "" });
    }, "Goods received. Warehouse stock and movement history updated.");
  };

  const savePurchaseReturn = (event) => {
    event.preventDefault();
    const selectedReceipt = data.receipts.find((item) => item.id === purchaseReturn.receipt_id);
    if (!selectedReceipt || !purchaseReturn.receipt_item_id) { setError("Select a valid goods receipt and receipt line."); return; }
    return run(async () => {
      await call({ action: "mutate", operation: "create_purchase_return", values: {
        receipt_id: purchaseReturn.receipt_id, return_date: dateOnly(),
        supplier_name: purchaseReturn.supplier_name.trim(), reason: purchaseReturn.reason.trim(),
        idempotency_key: purchaseReturnKey,
        items: [{ receipt_item_id: purchaseReturn.receipt_item_id, quantity: Number(purchaseReturn.quantity) }],
      }});
      setPurchaseReturn({ receipt_id: "", receipt_item_id: "", quantity: "", supplier_name: "", reason: "" });
      setPurchaseReturnKey(uid());
      await refresh();
    }, "Supplier return recorded. A supplier credit note was issued and warehouse stock updated.");
  };

  const saveSalesOrder=(event)=>{
    event.preventDefault();
    return run(async()=>{
      await call({action:"mutate",operation:"create_sales_order",values:{
        client_id:salesOrderForm.client_id,currency_code:account.currency_code,order_date:salesOrderForm.order_date,
        expected_date:salesOrderForm.expected_date||null,notes:salesOrderForm.notes||null,idempotency_key:salesOrderKey,
        items:[{description:salesOrderForm.description.trim(),quantity:Number(salesOrderForm.quantity),
          unit_price_minor:Math.round(Number(salesOrderForm.unit_price||0)*(10**digits(account.currency_code))),discount_minor:0,product_id:null}]
      }});
      setSalesOrderForm({client_id:"",order_date:dateOnly(),expected_date:"",description:"",quantity:"1",unit_price:"",notes:""});
      setSalesOrderKey(uid());
    },"Sales order created as a draft.");
  };
  const saveChallan=(event)=>{
    event.preventDefault();
    return run(async()=>{
      await call({action:"mutate",operation:"create_delivery_challan",values:{
        client_id:challanForm.client_id||null,sales_order_id:challanForm.sales_order_id||null,challan_date:challanForm.challan_date,
        notes:challanForm.notes||null,idempotency_key:challanKey,
        items:[{description:challanForm.description.trim(),quantity:Number(challanForm.quantity),product_id:challanForm.product_id||null}]
      }});
      setChallanForm({client_id:"",sales_order_id:"",challan_date:dateOnly(),description:"",quantity:"1",product_id:"",notes:""});
      setChallanKey(uid());
    },"Delivery challan created as a draft.");
  };
  const saveCreditDebitNote=(event)=>{
    event.preventDefault();
    const taxable=Math.round(Number(noteForm.taxable_amount||0)*(10**digits(account.currency_code)));
    const tax=Math.round(Number(noteForm.tax_amount||0)*(10**digits(account.currency_code)));
    return run(async()=>{
      await call({action:"mutate",operation:"create_credit_debit_note",values:{
        invoice_id:noteForm.invoice_id,note_type:noteForm.note_type,note_date:noteForm.note_date,reason:noteForm.reason.trim(),
        taxable_minor:taxable,tax_minor:tax,total_minor:taxable+tax,notes:noteForm.notes||null,idempotency_key:noteKey
      }});
      setNoteForm({invoice_id:"",note_type:"credit",note_date:dateOnly(),reason:"",taxable_amount:"",tax_amount:"",notes:""});
      setNoteKey(uid());
    },"Credit/debit note saved as a draft.");
  };
  const updateSalesDocument=(operation,values,success)=>run(async()=>{await call({action:"mutate",operation,values});},success);

  const inviteSupplier = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await callSupplierPortal({ action: "invite", ...supplierForm, supplier_id: supplierForm.supplier_id || null });
      setSupplierInviteUrl(result.invite_url || "");
      setSupplierInviteEmailSent(Boolean(result.email_sent));
      await loadSupplierPortal();
      setSupplierForm({ supplier_id: "", name: "", email: "", phone: "", tax_registration_number: "" });
    }, "Supplier invitation created.");
  };
  const reviewSupplier = (supplierId, decision) => run(async () => {
    await callSupplierPortal({ action: "decide", supplier_id: supplierId, decision });
    await loadSupplierPortal();
  }, decision === "approved" ? "Supplier approved." : "Supplier application rejected.");

  const saveProductBarcode = (event) => {
    event.preventDefault();
    run(async () => {
      await call({ action: "mutate", operation: "set_product_barcode", values: { product_id: barcodeForm.product_id, barcode: barcodeForm.barcode.trim() || null } });
      setBarcodeForm({ product_id: "", barcode: "" });
    }, "Product barcode saved.");
  };
  const registerInventorySerial = (event) => {
    event.preventDefault();
    run(async () => {
      await call({ action: "mutate", operation: "register_inventory_serial", values: { ...serialForm, batch_id: serialForm.batch_id || null, notes: serialForm.notes.trim() || null } });
      setSerialForm((current) => ({ ...current, serial_number: "", notes: "", idempotency_key: uid() }));
    }, "Serial number registered against available stock.");
  };
  const changeSerialStatus = (serial, status) => run(async () => {
    await call({ action: "mutate", operation: "update_inventory_serial_status", values: { serial_id: serial.id, status, idempotency_key: uid() } });
  }, "Serial status and stock ledger updated.");

  const tabs = section === "crm" ? [] : [
      { id: "warehouses", label: "Stock & warehouses", icon: WarehouseIcon },
      { id: "transfers", label: "Transfers", icon: ArrowLeftRight },
      { id: "purchasing", label: "Purchase orders", icon: ClipboardList },
      { id: "sales_docs", label: "Sales documents", icon: FileText },
      ...(["owner", "admin", "accountant", "manager"].includes(account.role) ? [{ id: "aging", label: "AR/AP ageing", icon: ClipboardList }] : []),
      ...(["owner", "admin", "manager"].includes(account.role) ? [{ id: "suppliers", label: "Supplier onboarding", icon: ClipboardList }] : []),
      { id: "traceability", label: "Serials & barcodes", icon: ClipboardList },
      { id: "movements", label: "Movement history", icon: History },
    ];

  const sectionTitle = section === "crm" ? "Customer relationship management"
    : section === "warehouses" ? "Inventory & warehouse"
      : section === "transfers" ? "Stock transfers"
        : section === "purchasing" ? "Purchase orders"
          : section === "sales_docs" ? "Sales documents"
            : section === "aging" ? "Receivables & payables ageing"
            : section === "suppliers" ? "Vendor onboarding & supplier portal"
            : section === "traceability" ? "Serial & barcode traceability"
          : "Movement history";
  const sectionDescription = section === "crm" ? "Manage leads, follow-ups and customer activity."
    : section === "warehouses" ? "One workspace for stock visibility, warehouse locations and reorder signals."
      : section === "transfers" ? "Move stock between locations with a traceable transfer record."
        : section === "purchasing" ? "Create supplier orders and receive goods into the right warehouse."
          : section === "sales_docs" ? "Prepare sales orders, delivery challans and credit/debit notes."
            : section === "aging" ? "Track unpaid customer invoices and supplier bills in currency-separated due-date buckets."
            : section === "suppliers" ? "Invite suppliers to submit their business profile through a secure one-time link, then review and approve submissions."
            : section === "traceability" ? "Assign unique product barcodes and track individual serialized units across stock status changes."
          : "A searchable audit trail of receipts, transfers and stock adjustments.";

  return <section className="mt-6 space-y-5">
    <div className="overflow-hidden rounded-2xl border border-[#E7E2F2] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8B7AAE]">Plivex workspace / {section === "crm" ? "CRM" : section === "sales_docs" ? "Sales" : section === "suppliers" ? "Suppliers" : "Inventory"}</p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{sectionTitle}</h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 sm:text-sm">{sectionDescription}</p>
        </div>
        <button type="button" className={secondary + " inline-flex items-center gap-2"} onClick={() => (section === "suppliers" ? loadSupplierPortal() : section === "aging" ? loadAging() : refresh()).catch((e) => setError(e.message))}>
          <RefreshCw className="h-4 w-4" /> Refresh data
        </button>
      </div>
      {section !== "crm" && <nav aria-label="Inventory workspace sections" className="flex gap-1 overflow-x-auto border-t border-slate-100 px-2 pt-2 sm:px-4">
        {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={section === item.id} onClick={() => { setSection(item.id); setError(""); setNotice(""); }} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${section === item.id ? "border-[#1749D8] text-[#1749D8]" : "border-transparent text-slate-500 hover:border-blue-200 hover:text-slate-800"}`}>
          <item.icon className="h-4 w-4" />{item.label}
        </button>)}
      </nav>}
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    {section === "crm" && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Open leads</p><p className="mt-1 text-2xl font-bold">{data.leads.filter((x) => !["won","lost"].includes(x.stage)).length}</p></div>
        <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Follow-ups due</p><p className="mt-1 text-2xl font-bold">{data.leads.filter((x) => x.next_follow_up_at && new Date(x.next_follow_up_at) <= new Date()).length}</p></div>
        <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Activities</p><p className="mt-1 text-2xl font-bold">{data.activities.length}</p></div>
      </div>
      <form onSubmit={saveLead} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <h2 className="font-semibold sm:col-span-2 lg:col-span-4">Add lead · automatic score {scoreLead(lead)}/100</h2>
        <input required className={input} placeholder="Lead name" value={lead.name} onChange={(e) => setLead({ ...lead, name: e.target.value })}/>
        <input className={input} placeholder="Company" value={lead.company} onChange={(e) => setLead({ ...lead, company: e.target.value })}/>
        <input className={input} type="email" placeholder="Email" value={lead.email} onChange={(e) => setLead({ ...lead, email: e.target.value })}/>
        <input className={input} placeholder="Phone" value={lead.phone} onChange={(e) => setLead({ ...lead, phone: e.target.value })}/>
        <input className={input} placeholder="Lead source" value={lead.source} onChange={(e) => setLead({ ...lead, source: e.target.value })}/>
        <input className={input} placeholder="Requirement" value={lead.requirement} onChange={(e) => setLead({ ...lead, requirement: e.target.value })}/>
        <input className={input} type="number" min="0" step="0.01" placeholder={`Estimated value (${account.currency_code})`} value={lead.value} onChange={(e) => setLead({ ...lead, value: e.target.value })}/>
        <select className={input} value={lead.stage} onChange={(e) => setLead({ ...lead, stage: e.target.value })}>{["new","qualified","proposal","negotiation","won","lost"].map((x) => <option key={x} value={x}>{x}</option>)}</select>
        <label className="text-xs text-slate-500">Next follow-up<input className={input+" mt-1"} type="date" value={lead.followUp} onChange={(e) => setLead({ ...lead, followUp: e.target.value })}/></label>
        <button disabled={busy} className={button}>Save lead</button>
      </form>
      <form onSubmit={saveActivity} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-3">
        <h2 className="font-semibold sm:col-span-3">Log customer interaction</h2>
        <select required className={input} value={activity.lead_id} onChange={(e) => setActivity({ ...activity, lead_id: e.target.value })}><option value="">Choose lead</option>{data.leads.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select className={input} value={activity.activity_type} onChange={(e) => setActivity({ ...activity, activity_type: e.target.value })}>{["note","call","email","meeting","follow_up"].map((x) => <option key={x}>{x}</option>)}</select>
        <input required className={input} placeholder="Interaction notes" value={activity.body} onChange={(e) => setActivity({ ...activity, body: e.target.value })}/>
        <button disabled={busy || !data.leads.length} className={button+" sm:col-span-3"}>Add activity</button>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-500"><tr>{["Lead","Company","Stage","Score","Value","Next follow-up"].map((x)=><th key={x} className="whitespace-nowrap px-3 py-3">{x}</th>)}</tr></thead><tbody className="divide-y">{data.leads.map((x)=><tr key={x.id}><td className="px-3 py-3 font-medium">{x.name}</td><td className="px-3 py-3">{x.company || "—"}</td><td className="px-3 py-3"><select className="rounded border border-slate-200 bg-white p-1 capitalize" value={x.stage} disabled={busy} onChange={(e)=>updateLead(x.id,{stage:e.target.value})}>{["new","qualified","proposal","negotiation","won","lost"].map((stage)=><option key={stage} value={stage}>{stage}</option>)}</select></td><td className="px-3 py-3">{x.score}/100</td><td className="px-3 py-3">{money(x.estimated_value_minor, x.currency_code)}</td><td className="px-3 py-3">{x.next_follow_up_at ? new Date(x.next_follow_up_at).toLocaleDateString() : "—"}</td></tr>)}</tbody></table>{!data.leads.length && <p className="p-6 text-center text-sm text-slate-500">No leads yet.</p>}</div>
    </>}

    {section === "warehouses" && <>
      <div className="rounded-xl border border-[#E7E2F2] bg-white px-4 py-3 shadow-sm">
        <div className="grid grid-cols-2 gap-y-3 sm:grid-cols-4 sm:divide-x sm:divide-slate-100">
          <div className="pr-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Active warehouses</p><p className="mt-1 text-xl font-bold text-slate-900">{activeWarehouses.length}</p></div>
          <div className="sm:px-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Stock lines</p><p className="mt-1 text-xl font-bold text-slate-900">{data.stock.length}</p></div>
          <div className="sm:px-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Units on hand</p><p className="mt-1 text-xl font-bold text-slate-900">{totalUnits.toLocaleString()}</p></div>
          <div className="sm:pl-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Inventory value</p><p className="mt-1 text-xl font-bold text-[#1749D8]">{money(inventoryValue, account.currency_code)}</p></div>
        </div>
        {lowStockLines.length > 0 && <p className="mt-3 border-t border-rose-100 pt-2 text-xs font-medium text-rose-700">{lowStockLines.length} stock lines are at or below their reorder level.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-bold text-slate-900">Warehouse locations</h2><p className="text-xs text-slate-500">Locations and their current stock footprint</p></div>
        <button type="button" className={button + " inline-flex items-center gap-2"} onClick={() => setShowWarehouseForm((value) => !value)}><Plus className="h-4 w-4"/>{showWarehouseForm ? "Close form" : "Add warehouse"}</button>
      </div>
      {showWarehouseForm && <form onSubmit={async (event) => { if (await saveWarehouse(event)) setShowWarehouseForm(false); }} className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:grid-cols-4">
        <input required className={input} placeholder="Warehouse code (e.g. MAIN)" value={warehouse.code} onChange={(e) => setWarehouse({ ...warehouse, code: e.target.value })}/>
        <input required className={input} placeholder="Warehouse name" value={warehouse.name} onChange={(e) => setWarehouse({ ...warehouse, name: e.target.value })}/>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={warehouse.is_default} onChange={(e) => setWarehouse({ ...warehouse, is_default: e.target.checked })}/> Default location</label>
        <button disabled={busy} className={button}>Save warehouse</button>
      </form>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Warehouse</th><th className="px-4 py-3">Code</th><th className="px-4 py-3">Stock lines</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Default</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{data.warehouses.map((w) => <tr key={w.id} className="hover:bg-blue-50/30"><td className="px-4 py-3 font-semibold text-slate-900">{w.name}</td><td className="px-4 py-3 text-slate-500">{w.code}</td><td className="px-4 py-3 tabular-nums">{data.stock.filter((line) => line.warehouse_id === w.id).length}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${w.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{w.is_active ? "Active" : "Inactive"}</span></td><td className="px-4 py-3 text-slate-500">{w.is_default ? "Default" : "—"}</td></tr>)}</tbody>
        </table>
        {!data.warehouses.length && <p className="p-8 text-center text-sm text-slate-500">No warehouse locations yet. Add your first warehouse to begin tracking stock by location.</p>}
      </div>
      <div><div className="mb-2 flex items-end justify-between gap-3"><div><h2 className="text-base font-bold text-slate-900">Stock by location</h2><p className="text-xs text-slate-500">Live quantities and reorder thresholds</p></div><span className="text-xs text-slate-400">{data.stock.length} lines</span></div>
        <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm xl:block"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Product</th><th className="px-4 py-3">Warehouse</th><th className="px-4 py-3 text-right">On hand</th><th className="px-4 py-3 text-right">Reorder at</th><th className="px-4 py-3">Status</th></tr></thead><tbody className="divide-y divide-slate-100">{data.stock.map((line) => { const product = productMap.get(line.product_id); const low = Number(line.quantity || 0) <= Number(line.reorder_level || 0); return <tr key={line.warehouse_id + line.product_id} className="hover:bg-slate-50"><td className="px-4 py-4 font-semibold text-slate-900">{product?.name || "Stock item"}</td><td className="px-4 py-4 text-slate-500">{data.warehouses.find((w) => w.id === line.warehouse_id)?.name || "—"}</td><td className="px-4 py-4 text-right font-semibold tabular-nums">{line.quantity}</td><td className="px-4 py-4 text-right text-slate-500 tabular-nums">{line.reorder_level}</td><td className="px-4 py-4">{low ? <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700">Reorder</span> : <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Healthy</span>}</td></tr>; })}</tbody></table></div><div className="space-y-2 xl:hidden">{data.stock.map((line) => { const product = productMap.get(line.product_id); const low = Number(line.quantity || 0) <= Number(line.reorder_level || 0); const warehouseName = data.warehouses.find((w) => w.id === line.warehouse_id)?.name || "Warehouse"; return <article key={line.warehouse_id + line.product_id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{product?.name || "Stock item"}</p><p className="mt-1 truncate text-xs text-slate-500">{warehouseName}</p></div><span className={low ? "shrink-0 rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700" : "shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700"}>{low ? "Reorder" : "Healthy"}</span></div><div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">On hand</p><p className="mt-1 text-sm font-semibold tabular-nums text-slate-800">{line.quantity}</p></div><div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Reorder at</p><p className="mt-1 text-sm font-semibold tabular-nums text-slate-800">{line.reorder_level}</p></div></div></article>; })}{!data.stock.length && <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Stock levels will appear here after goods are received or transferred.</p>}</div>
      </div>
    </>}

    {section === "transfers" && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-bold">Transfer register</h2><p className="text-xs text-slate-500">Every transfer is recorded against its source and destination.</p></div><button type="button" className={button + " inline-flex items-center gap-2"} onClick={() => setShowTransferForm((value) => !value)}><Plus className="h-4 w-4"/>{showTransferForm ? "Close form" : "New transfer"}</button></div>
      {showTransferForm && <form onSubmit={async (event) => { if (await saveTransfer(event)) setShowTransferForm(false); }} className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <select required className={input} value={transfer.from} onChange={(e)=>setTransfer({...transfer,from:e.target.value})}><option value="">From warehouse</option>{activeWarehouses.map((w)=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select required className={input} value={transfer.to} onChange={(e)=>setTransfer({...transfer,to:e.target.value})}><option value="">To warehouse</option>{activeWarehouses.filter((w)=>w.id!==transfer.from).map((w)=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select required className={input} value={transfer.product_id} onChange={(e)=>setTransfer({...transfer,product_id:e.target.value})}><option value="">Product</option>{data.products.map((p)=><option key={p.id} value={p.id}>{p.name} {p.sku ? "· "+p.sku : ""}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={input} placeholder="Quantity" value={transfer.quantity} onChange={(e)=>setTransfer({...transfer,quantity:e.target.value})}/>
        <button disabled={busy || activeWarehouses.length < 2 || !data.products.length} className={button}>Confirm transfer</button>
      </form>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[600px] text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3 text-left">Created</th><th className="px-4 py-3 text-left">Source</th><th className="px-4 py-3 text-left">Destination</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-left">Reference</th></tr></thead><tbody className="divide-y divide-slate-100">{data.transfers.map((t)=><tr key={t.id} className="hover:bg-blue-50/30"><td className="whitespace-nowrap px-4 py-3">{new Date(t.created_at).toLocaleString()}</td><td className="px-4 py-3 font-medium">{data.warehouses.find((w)=>w.id===t.from_warehouse_id)?.name || "—"}</td><td className="px-4 py-3 font-medium">{data.warehouses.find((w)=>w.id===t.to_warehouse_id)?.name || "—"}</td><td className="px-4 py-3 capitalize">{t.status}</td><td className="px-4 py-3 font-mono text-xs text-slate-400">{String(t.id).slice(0, 8)}</td></tr>)}</tbody></table>{!data.transfers.length && <p className="p-8 text-center text-sm text-slate-500">No transfers recorded yet.</p>}</div>
    </>}

    {section === "purchasing" && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-bold">Purchase order register</h2><p className="text-xs text-slate-500">Track supplier commitments, partial receipts and outstanding quantities.</p></div><div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => setShowReceiptForm((value) => !value)}>Receive goods</button><button type="button" className={button + " inline-flex items-center gap-2"} onClick={() => setShowOrderForm((value) => !value)}><Plus className="h-4 w-4"/>{showOrderForm ? "Close form" : "New purchase order"}</button></div></div>
      {showOrderForm && <form onSubmit={async (event) => { if (await saveOrder(event)) setShowOrderForm(false); }} className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2"><label className="block text-xs font-semibold text-slate-700">Find saved supplier by GSTIN<input className={input + " mt-1"} value={supplierGstinLookup} maxLength={15} autoCapitalize="characters" placeholder="Enter 15-character GSTIN" onChange={(e)=>{ const value=e.target.value.toUpperCase().replace(/\s/g,""); setSupplierGstinLookup(value); const matches=findSavedGstinRecords(data.suppliers,value); if(matches.length===1) setOrder((current)=>({...current,supplier_name:matches[0].name})); }}/></label>{supplierGstinLookup.trim() && (supplierGstinParsed.ok ? <p className="mt-1 text-xs text-slate-600">Format detected · {supplierGstinParsed.stateName} · {supplierGstinParsed.panEntityType}. {supplierGstinMatches.length===1 ? "Saved supplier matched and selected." : supplierGstinMatches.length>1 ? "Multiple suppliers match; verify the supplier name before saving." : "No saved supplier matched. This is a local workspace lookup only."}</p> : <p className="mt-1 text-xs text-amber-700">{supplierGstinParsed.message}</p>)}</div><input required className={input} placeholder="Supplier name" value={order.supplier_name} onChange={(e)=>setOrder({...order,supplier_name:e.target.value})}/>
        <input className={input} placeholder="Supplier reference (optional)" value={order.supplier_reference} onChange={(e)=>setOrder({...order,supplier_reference:e.target.value})}/>
        <input type="date" className={input} value={order.expected_date} onChange={(e)=>setOrder({...order,expected_date:e.target.value})}/>
        <select required className={input} value={order.product_id} onChange={(e)=>setOrder({...order,product_id:e.target.value})}><option value="">Choose product</option>{data.products.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={input} placeholder="Quantity" value={order.quantity} onChange={(e)=>setOrder({...order,quantity:e.target.value})}/>
        <input required type="number" min="0" step="0.01" className={input} placeholder={`Unit cost (${account.currency_code})`} value={order.unit_cost} onChange={(e)=>setOrder({...order,unit_cost:e.target.value})}/>
        <button disabled={busy || !data.products.length} className={button+" sm:col-span-2 lg:col-span-3"}>Save purchase order</button>
      </form>}
      {showReceiptForm && <form onSubmit={async (event) => { if (await receiveOrder(event)) setShowReceiptForm(false); }} className="grid gap-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <select required className={input} value={receipt.order_id} onChange={(e)=>setReceipt({...receipt,order_id:e.target.value,item_id:""})}><option value="">Purchase order</option>{data.orders.filter((o)=>["ordered","partially_received"].includes(o.status)).map((o)=><option key={o.id} value={o.id}>{o.supplier_name} · {o.status}</option>)}</select>
        <select required className={input} value={receipt.warehouse_id} onChange={(e)=>setReceipt({...receipt,warehouse_id:e.target.value})}><option value="">Destination warehouse</option>{activeWarehouses.map((w)=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select required className={input} value={receipt.item_id} onChange={(e)=>setReceipt({...receipt,item_id:e.target.value})}><option value="">Order line</option>{selectedOrderItems.map((i)=><option key={i.id} value={i.id}>{productMap.get(i.product_id)?.name || "Product"} · remaining {(Number(i.quantity_ordered)-Number(i.quantity_received)).toFixed(4)}</option>)}</select>
        <input required type="number" min="0.0001" step="0.0001" className={input} placeholder="Received quantity" value={receipt.quantity} onChange={(e)=>setReceipt({...receipt,quantity:e.target.value})}/>
        <input className={input} placeholder="Batch number (optional)" value={receipt.batch_number} onChange={(e)=>setReceipt({...receipt,batch_number:e.target.value})}/>
        <input type="date" className={input} value={receipt.expires_on} onChange={(e)=>setReceipt({...receipt,expires_on:e.target.value})}/>
        <button disabled={busy || !selectedOrderItems.length || !receipt.warehouse_id} className={button+" sm:col-span-2 lg:col-span-3"}>Confirm goods receipt</button>
      </form>}
      <form onSubmit={savePurchaseReturn} className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2 lg:col-span-3"><h3 className="text-sm font-bold text-slate-900">Supplier purchase return</h3><p className="text-xs text-slate-500">Return received goods against a posted receipt. Quantity and available stock are revalidated atomically.</p></div>
        <select required className={input} value={purchaseReturn.receipt_id} onChange={(e)=>{const selected=data.receipts.find(x=>x.id===e.target.value);setPurchaseReturn({...purchaseReturn,receipt_id:e.target.value,receipt_item_id:"",supplier_name:selected?.supplier_name||purchaseReturn.supplier_name});}}>
          <option value="">Select goods receipt</option>{data.receipts.map((r)=><option key={r.id} value={r.id}>{data.orders.find(o=>o.id===r.purchase_order_id)?.supplier_name||"Supplier"} · {String(r.id).slice(0,8)}</option>)}
        </select>
        <select required className={input} value={purchaseReturn.receipt_item_id} onChange={(e)=>setPurchaseReturn({...purchaseReturn,receipt_item_id:e.target.value})}>
          <option value="">Select received item</option>{data.receiptItems.filter(x=>x.receipt_id===purchaseReturn.receipt_id).map(x=><option key={x.id} value={x.id}>{productMap.get(x.product_id)?.name||"Product"} · received {Number(x.quantity).toFixed(4)}</option>)}
        </select>
        <input required type="number" min="0.0001" step="0.0001" className={input} placeholder="Return quantity" value={purchaseReturn.quantity} onChange={(e)=>setPurchaseReturn({...purchaseReturn,quantity:e.target.value})}/>
        <input required className={input} maxLength="200" placeholder="Supplier name" value={purchaseReturn.supplier_name} onChange={(e)=>setPurchaseReturn({...purchaseReturn,supplier_name:e.target.value})}/>
        <input required className={input} maxLength="1000" placeholder="Return reason" value={purchaseReturn.reason} onChange={(e)=>setPurchaseReturn({...purchaseReturn,reason:e.target.value})}/>
        <button disabled={busy||!data.receipts.length||!data.receiptItems.length} className={button+" sm:col-span-2 lg:col-span-3"}>Record supplier return</button>
      </form>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[650px] text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3 text-left">Supplier</th><th className="px-4 py-3 text-left">Order date</th><th className="px-4 py-3 text-right">Order value</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-left">Expected</th></tr></thead><tbody className="divide-y divide-slate-100">{data.orders.map((o)=><tr key={o.id} className="hover:bg-violet-50/30"><td className="px-4 py-3 font-semibold">{o.supplier_name}</td><td className="px-4 py-3 text-slate-500">{o.order_date}</td><td className="px-4 py-3 text-right tabular-nums">{money(o.subtotal_minor, o.currency_code)}</td><td className="px-4 py-3 capitalize">{o.status.replaceAll("_"," ")}</td><td className="px-4 py-3 text-slate-500">{o.expected_date || "—"}</td></tr>)}</tbody></table>{!data.orders.length && <p className="p-8 text-center text-sm text-slate-500">No purchase orders yet. Create an order to start tracking incoming stock.</p>}</div>
    </>}

    {section === "sales_docs" && <>
      <div className="grid gap-4 xl:grid-cols-3">
        <form onSubmit={saveSalesOrder} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div><h2 className="text-sm font-bold">New sales order</h2><p className="text-xs text-slate-500">Create a draft customer order.</p></div>
          <select required className={input} value={salesOrderForm.client_id} onChange={(e)=>setSalesOrderForm({...salesOrderForm,client_id:e.target.value})}><option value="">Select customer</option>{data.clients.filter(x=>!["inactive","archived"].includes(String(x.status||"").toLowerCase())).map(x=><option key={x.id} value={x.id}>{x.name||x.company_name}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><input required type="date" className={input} value={salesOrderForm.order_date} onChange={(e)=>setSalesOrderForm({...salesOrderForm,order_date:e.target.value})}/><input type="date" className={input} value={salesOrderForm.expected_date} onChange={(e)=>setSalesOrderForm({...salesOrderForm,expected_date:e.target.value})}/></div>
          <input required className={input} placeholder="Item / service description" value={salesOrderForm.description} onChange={(e)=>setSalesOrderForm({...salesOrderForm,description:e.target.value})}/>
          <div className="grid grid-cols-2 gap-2"><input required type="number" min="0.0001" step="0.0001" className={input} placeholder="Quantity" value={salesOrderForm.quantity} onChange={(e)=>setSalesOrderForm({...salesOrderForm,quantity:e.target.value})}/><input required type="number" min="0" step="0.01" className={input} placeholder={`Unit price (${account.currency_code})`} value={salesOrderForm.unit_price} onChange={(e)=>setSalesOrderForm({...salesOrderForm,unit_price:e.target.value})}/></div>
          <textarea className={input} rows="2" placeholder="Notes (optional)" value={salesOrderForm.notes} onChange={(e)=>setSalesOrderForm({...salesOrderForm,notes:e.target.value})}/>
          <button disabled={busy||!data.clients.length} className={button+" w-full"}>Save sales order draft</button>
        </form>
        <form onSubmit={saveChallan} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div><h2 className="text-sm font-bold">New delivery challan</h2><p className="text-xs text-slate-500">Record goods dispatched to a customer.</p></div>
          <select className={input} value={challanForm.sales_order_id} onChange={(e)=>{const order=data.salesOrders.find(x=>x.id===e.target.value);setChallanForm({...challanForm,sales_order_id:e.target.value,client_id:order?.client_id||challanForm.client_id});}}><option value="">Link sales order (optional)</option>{data.salesOrders.filter(x=>["draft","confirmed"].includes(x.status)).map(x=><option key={x.id} value={x.id}>{x.order_number}</option>)}</select>
          <select required className={input} value={challanForm.client_id} onChange={(e)=>setChallanForm({...challanForm,client_id:e.target.value})}><option value="">Select customer</option>{data.clients.filter(x=>x.status==="active").map(x=><option key={x.id} value={x.id}>{x.name||x.company_name}</option>)}</select>
          <input required type="date" className={input} value={challanForm.challan_date} onChange={(e)=>setChallanForm({...challanForm,challan_date:e.target.value})}/>
          <input required className={input} placeholder="Goods / item description" value={challanForm.description} onChange={(e)=>setChallanForm({...challanForm,description:e.target.value})}/>
          <div className="grid grid-cols-2 gap-2"><input required type="number" min="0.0001" step="0.0001" className={input} placeholder="Quantity" value={challanForm.quantity} onChange={(e)=>setChallanForm({...challanForm,quantity:e.target.value})}/><select className={input} value={challanForm.product_id} onChange={(e)=>setChallanForm({...challanForm,product_id:e.target.value})}><option value="">No product link</option>{data.products.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <textarea className={input} rows="2" placeholder="Notes (optional)" value={challanForm.notes} onChange={(e)=>setChallanForm({...challanForm,notes:e.target.value})}/>
          <button disabled={busy} className={button+" w-full"}>Save delivery challan draft</button>
        </form>
        <form onSubmit={saveCreditDebitNote} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div><h2 className="text-sm font-bold">New credit / debit note</h2><p className="text-xs text-slate-500">Create a draft adjustment linked to an invoice.</p></div>
          <select required className={input} value={noteForm.invoice_id} onChange={(e)=>setNoteForm({...noteForm,invoice_id:e.target.value})}><option value="">Select invoice</option>{data.invoices.filter(x=>!["draft","cancelled","canceled","void"].includes(String(x.status||"").toLowerCase())).map(x=><option key={x.id} value={x.id}>{x.invoice_number||x.number||x.id.slice(0,8)} · {x.status}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><select className={input} value={noteForm.note_type} onChange={(e)=>setNoteForm({...noteForm,note_type:e.target.value})}><option value="credit">Credit note</option><option value="debit">Debit note</option></select><input required type="date" className={input} value={noteForm.note_date} onChange={(e)=>setNoteForm({...noteForm,note_date:e.target.value})}/></div>
          <input required className={input} maxLength="500" placeholder="Reason for adjustment" value={noteForm.reason} onChange={(e)=>setNoteForm({...noteForm,reason:e.target.value})}/>
          <div className="grid grid-cols-2 gap-2"><input required type="number" min="0.01" step="0.01" className={input} placeholder={`Taxable (${account.currency_code})`} value={noteForm.taxable_amount} onChange={(e)=>setNoteForm({...noteForm,taxable_amount:e.target.value})}/><input required type="number" min="0" step="0.01" className={input} placeholder={`Tax (${account.currency_code})`} value={noteForm.tax_amount} onChange={(e)=>setNoteForm({...noteForm,tax_amount:e.target.value})}/></div>
          <textarea className={input} rows="2" placeholder="Notes (optional)" value={noteForm.notes} onChange={(e)=>setNoteForm({...noteForm,notes:e.target.value})}/>
          <button disabled={busy||!data.invoices.length} className={button+" w-full"}>Save note draft</button>
        </form>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><div className="border-b px-4 py-3"><h3 className="text-sm font-bold">Sales orders</h3></div><table className="min-w-[480px] w-full text-xs"><thead className="bg-slate-50"><tr>{["Order","Date","Customer","Value","Status","Action"].map(x=><th key={x} className="px-3 py-2 text-left">{x}</th>)}</tr></thead><tbody className="divide-y">{data.salesOrders.map(x=><tr key={x.id}><td className="px-3 py-2 font-mono">{x.order_number}</td><td className="px-3 py-2">{x.order_date}</td><td className="px-3 py-2">{data.clients.find(c=>c.id===x.client_id)?.name||"Customer"}</td><td className="px-3 py-2">{money(x.subtotal_minor,x.currency_code)}</td><td className="px-3 py-2 capitalize">{x.status}</td><td className="px-3 py-2"><select className="rounded border p-1" value={x.status} disabled={busy||["cancelled","fulfilled"].includes(x.status)} onChange={(e)=>updateSalesDocument("update_sales_order_status",{sales_order_id:x.id,status:e.target.value},"Sales order status updated.")}><option value="draft">Draft</option>{x.status==="draft"&&<><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></>}{x.status==="confirmed"&&<><option value="fulfilled">Fulfilled</option><option value="cancelled">Cancelled</option></>}</select></td></tr>)}</tbody></table>{!data.salesOrders.length&&<p className="p-4 text-center text-xs text-slate-500">No sales orders yet.</p>}</div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><div className="border-b px-4 py-3"><h3 className="text-sm font-bold">Delivery challans</h3></div><table className="min-w-[480px] w-full text-xs"><thead className="bg-slate-50"><tr>{["Challan","Date","Customer","Status","Action"].map(x=><th key={x} className="px-3 py-2 text-left">{x}</th>)}</tr></thead><tbody className="divide-y">{data.challans.map(x=><tr key={x.id}><td className="px-3 py-2 font-mono">{x.challan_number}</td><td className="px-3 py-2">{x.challan_date}</td><td className="px-3 py-2">{data.clients.find(c=>c.id===x.client_id)?.name||"Customer"}</td><td className="px-3 py-2 capitalize">{x.status}</td><td className="px-3 py-2"><select className="rounded border p-1" value={x.status} disabled={busy||["delivered","returned","cancelled"].includes(x.status)} onChange={(e)=>updateSalesDocument("update_delivery_challan_status",{challan_id:x.id,status:e.target.value},"Delivery challan status updated.")}><option value="draft">Draft</option>{x.status==="draft"&&<><option value="issued">Issued</option><option value="cancelled">Cancelled</option></>}{x.status==="issued"&&<><option value="delivered">Delivered</option><option value="returned">Returned</option><option value="cancelled">Cancelled</option></>}</select></td></tr>)}</tbody></table>{!data.challans.length&&<p className="p-4 text-center text-xs text-slate-500">No delivery challans yet.</p>}</div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><div className="border-b px-4 py-3"><h3 className="text-sm font-bold">Credit / debit notes</h3></div><table className="min-w-[480px] w-full text-xs"><thead className="bg-slate-50"><tr>{["Note","Type","Date","Total","Status","Action"].map(x=><th key={x} className="px-3 py-2 text-left">{x}</th>)}</tr></thead><tbody className="divide-y">{data.notes.map(x=><tr key={x.id}><td className="px-3 py-2 font-mono">{x.note_number}</td><td className="px-3 py-2 capitalize">{x.note_type}</td><td className="px-3 py-2">{x.note_date}</td><td className="px-3 py-2">{money(x.total_minor,x.currency_code)}</td><td className="px-3 py-2 capitalize">{x.status}</td><td className="px-3 py-2"><select className="rounded border p-1" value={x.status} disabled={busy||x.status!=="draft"} onChange={(e)=>updateSalesDocument("update_credit_debit_note_status",{note_id:x.id,status:e.target.value},"Credit/debit note status updated.")}><option value="draft">Draft</option><option value="issued">Issued</option><option value="void">Void</option></select></td></tr>)}</tbody></table>{!data.notes.length&&<p className="p-4 text-center text-xs text-slate-500">No credit/debit notes yet.</p>}</div>
      </div>
      <p className="text-xs text-slate-500">Sales orders, delivery challans and credit/debit notes are saved as workspace documents. Issuing a note does not automatically post a journal adjustment; reconcile and review the source invoice before accounting treatment.</p>
    </>}

    {section === "aging" && !["owner", "admin", "accountant", "manager"].includes(account.role) && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Only workspace owners, admins, accountants and managers can view financial ageing.</p>}
    {section === "aging" && ["owner", "admin", "accountant", "manager"].includes(account.role) && <>
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div><h2 className="text-sm font-bold">Open balances by due date</h2><p className="mt-1 text-xs text-slate-500">Totals include all qualifying records; detail rows are capped at 200 per side.</p></div>
        <label className="text-xs font-semibold text-slate-600">Ageing as of<input type="date" className={input+" mt-1 block"} value={agingAsOf} onChange={(e)=>setAgingAsOf(e.target.value)}/></label>
        <button type="button" className={secondary} disabled={busy} onClick={()=>loadAging().catch((e)=>setError(e.message))}>Refresh ageing</button>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {[{title:"Accounts receivable",rows:agingData?.ar_totals_by_currency||[]},{title:"Accounts payable",rows:agingData?.ap_totals_by_currency||[]}].map((group)=><div key={group.title} className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><div className="border-b px-4 py-3"><h3 className="text-sm font-bold">{group.title}</h3></div><table className="w-full min-w-[520px] text-xs"><thead className="bg-slate-50"><tr>{["Currency","Current","1–30 days","31–60 days","61–90 days","90+ days","Undated"].map((label)=><th key={label} className="px-3 py-2 text-right first:text-left">{label}</th>)}</tr></thead><tbody className="divide-y">{group.rows.map((row)=><tr key={row.currency_code}><td className="px-3 py-2 font-semibold">{row.currency_code}</td>{["current_minor","days_1_30_minor","days_31_60_minor","days_61_90_minor","over_90_minor","undated_minor"].map((field)=><td key={field} className="px-3 py-2 text-right tabular-nums">{money(row[field],row.currency_code)}</td>)}</tr>)}</tbody></table>{!group.rows.length&&<p className="p-4 text-center text-xs text-slate-500">No outstanding balances.</p>}</div>)}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {[{title:"Open customer invoices",rows:agingData?.accounts_receivable||[]},{title:"Open supplier bills",rows:agingData?.accounts_payable||[]}].map((group)=><div key={group.title} className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><div className="border-b px-4 py-3"><h3 className="text-sm font-bold">{group.title}</h3></div><table className="w-full min-w-[560px] text-xs"><thead className="bg-slate-50"><tr>{["Reference","Counterparty","Due date","Days overdue","Bucket","Outstanding"].map((label)=><th key={label} className="px-3 py-2 text-left">{label}</th>)}</tr></thead><tbody className="divide-y">{group.rows.map((row)=><tr key={row.id}><td className="px-3 py-2 font-mono">{row.reference||"—"}</td><td className="px-3 py-2">{row.counterparty}</td><td className="px-3 py-2">{row.due_date||"Undated"}</td><td className="px-3 py-2 tabular-nums">{row.overdue_days===null?"—":row.overdue_days}</td><td className="px-3 py-2 capitalize">{String(row.ageing_bucket||"").replaceAll("_"," ")}</td><td className="px-3 py-2 text-right font-semibold">{money(row.outstanding_minor,row.currency_code)}</td></tr>)}</tbody></table>{!group.rows.length&&<p className="p-4 text-center text-xs text-slate-500">No outstanding records in the detail sample.</p>}</div>)}
      </div>
      <p className="text-xs text-slate-500">Ageing is calculated from invoice and supplier-bill due dates. Records without a due date are shown separately as Undated, not Current. Monetary totals remain separated by currency.</p>
    </>}
    {section === "suppliers" && !["owner", "admin", "manager"].includes(account.role) && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Only workspace owners, admins and managers can manage supplier onboarding.</p>}
    {section === "suppliers" && ["owner", "admin", "manager"].includes(account.role) && <>
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-xs leading-relaxed text-blue-900">
        Supplier invitations are single-use links that expire after 7 days. Suppliers submit their own business details; workspace managers review each submission before approval. Email delivery depends on the workspace email provider configuration.
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
        <form onSubmit={inviteSupplier} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div><h2 className="text-sm font-bold">Invite a supplier</h2><p className="mt-1 text-xs text-slate-500">Choose a saved supplier or create a new supplier record.</p></div>
          <label className="block text-xs font-semibold text-slate-600">Existing supplier (optional)<select className={input+" mt-1"} value={supplierForm.supplier_id} onChange={(e)=>{const id=e.target.value;const existing=data.suppliers.find((item)=>item.id===id);setSupplierForm({supplier_id:id,name:existing?.name||supplierForm.name,email:existing?.email||supplierForm.email,phone:existing?.phone||supplierForm.phone,tax_registration_number:existing?.tax_registration_number||supplierForm.tax_registration_number});}}><option value="">Create a new supplier</option>{data.suppliers.map((item)=><option key={item.id} value={item.id}>{item.name} · {item.email||"no email"}</option>)}</select></label>
          <label className="block text-xs font-semibold text-slate-600">Supplier / business name *<input required maxLength={200} className={input+" mt-1"} value={supplierForm.name} onChange={(e)=>setSupplierForm((v)=>({...v,name:e.target.value}))}/></label>
          <label className="block text-xs font-semibold text-slate-600">Supplier email *<input required type="email" maxLength={254} className={input+" mt-1"} value={supplierForm.email} onChange={(e)=>setSupplierForm((v)=>({...v,email:e.target.value}))}/></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">Phone<input maxLength={40} className={input+" mt-1"} value={supplierForm.phone} onChange={(e)=>setSupplierForm((v)=>({...v,phone:e.target.value}))}/></label>
            <label className="block text-xs font-semibold text-slate-600">Tax registration no.<input maxLength={80} className={input+" mt-1"} value={supplierForm.tax_registration_number} onChange={(e)=>setSupplierForm((v)=>({...v,tax_registration_number:e.target.value}))}/></label>
          </div>
          <button type="submit" className={button} disabled={busy || !supplierForm.name.trim() || !supplierForm.email.trim()}>Create secure invitation</button>
        </form>
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold">Latest invitation</h2>
          {supplierInviteUrl ? <><p className="text-xs text-slate-600">{supplierInviteEmailSent ? "Invitation email sent successfully." : "Invitation created. Email could not be sent; share this secure link directly."}</p><input readOnly className={input+" font-mono text-xs"} value={supplierInviteUrl} onFocus={(e)=>e.target.select()}/><button type="button" className={secondary+" w-full"} onClick={()=>navigator.clipboard?.writeText(supplierInviteUrl)}>Copy invitation link</button></> : <p className="rounded-lg bg-slate-50 p-4 text-xs leading-5 text-slate-500">Create an invitation to generate a single-use supplier portal link. The raw token is never stored in the database.</p>}
          <div className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-500">The portal collects business identity, tax registration, contact, address and preferred payment terms. It does not collect bank passwords, card details or account credentials.</div>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-bold">Supplier onboarding register</h2><p className="mt-1 text-xs text-slate-500">Review submitted profiles and keep an approval record.</p></div>
        <table className="w-full min-w-[820px] text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Supplier","Contact","Tax registration","Status","Invite expiry","Review"].map((label)=><th key={label} className="px-3 py-3 text-left">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
          {supplierPortalRows.map((item)=><tr key={item.supplier_id}><td className="px-3 py-3"><div className="font-semibold">{item.legal_name||item.name}</div><div className="text-xs text-slate-500">{item.email}</div></td><td className="px-3 py-3">{item.contact_name||"—"}<div className="text-xs text-slate-500">{item.phone||""}</div></td><td className="px-3 py-3 font-mono text-xs">{item.tax_registration_number||"—"}</td><td className="px-3 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-xs capitalize">{item.status}</span></td><td className="px-3 py-3 text-xs text-slate-500">{item.invite_expires_at ? new Date(item.invite_expires_at).toLocaleDateString() : "—"}<div className="capitalize">{item.invite_status||"—"}</div></td><td className="px-3 py-3">{item.status==="submitted" ? <div className="flex gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>reviewSupplier(item.supplier_id,"approved")}>Approve</button><button type="button" className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50" disabled={busy} onClick={()=>reviewSupplier(item.supplier_id,"rejected")}>Reject</button></div> : <span className="text-xs text-slate-400">{item.review_note||"—"}</span>}</td></tr>)}
        </tbody></table>
        {!supplierPortalRows.length && <p className="p-8 text-center text-sm text-slate-500">No supplier invitations yet.</p>}
      </div>
    </>}
    {section === "traceability" && <>
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-xs leading-relaxed text-blue-900">
        Register serials only for units already present in the selected warehouse. Moving a serial to Sold or Damaged updates the stock and batch balance; Reserved is a tracking state and does not deduct stock.
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <form onSubmit={saveProductBarcode} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div><h2 className="text-sm font-bold">Product barcode</h2><p className="mt-1 text-xs text-slate-500">A barcode must be unique inside this workspace. Leave it blank to clear the current barcode.</p></div>
          <label className="block text-xs font-semibold text-slate-600">Product<select required className={input + " mt-1"} value={barcodeForm.product_id} onChange={(e) => setBarcodeForm((v) => ({ ...v, product_id: e.target.value }))}><option value="">Choose product</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sku ? " · " + p.sku : ""}</option>)}</select></label>
          <label className="block text-xs font-semibold text-slate-600">Barcode<input className={input + " mt-1"} minLength={3} maxLength={128} value={barcodeForm.barcode} onChange={(e) => setBarcodeForm((v) => ({ ...v, barcode: e.target.value }))} placeholder="Scan or type barcode"/></label>
          <button type="submit" className={button} disabled={busy || !barcodeForm.product_id}>Save barcode</button>
          <div className="overflow-x-auto rounded-lg border border-slate-100"><table className="w-full text-xs"><thead className="bg-slate-50"><tr><th className="px-3 py-2 text-left">Product</th><th className="px-3 py-2 text-left">SKU</th><th className="px-3 py-2 text-left">Barcode</th></tr></thead><tbody className="divide-y">{data.products.filter((p) => p.barcode).map((p) => <tr key={p.id}><td className="px-3 py-2 font-medium">{p.name}</td><td className="px-3 py-2">{p.sku || "—"}</td><td className="px-3 py-2 font-mono">{p.barcode}</td></tr>)}</tbody></table>{!data.products.some((p) => p.barcode) && <p className="p-3 text-center text-xs text-slate-500">No barcodes assigned yet.</p>}</div>
        </form>
        <form onSubmit={registerInventorySerial} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div><h2 className="text-sm font-bold">Register a serialized unit</h2><p className="mt-1 text-xs text-slate-500">Each serial number can be registered once per workspace.</p></div>
          <label className="block text-xs font-semibold text-slate-600">Product<select required className={input + " mt-1"} value={serialForm.product_id} onChange={(e) => setSerialForm((v) => ({ ...v, product_id: e.target.value, batch_id: "" }))}><option value="">Choose product</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sku ? " · " + p.sku : ""}</option>)}</select></label>
          <label className="block text-xs font-semibold text-slate-600">Warehouse<select required className={input + " mt-1"} value={serialForm.warehouse_id} onChange={(e) => setSerialForm((v) => ({ ...v, warehouse_id: e.target.value, batch_id: "" }))}><option value="">Choose warehouse</option>{activeWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label className="block text-xs font-semibold text-slate-600">Batch (optional)<select className={input + " mt-1"} value={serialForm.batch_id} onChange={(e) => setSerialForm((v) => ({ ...v, batch_id: e.target.value }))}><option value="">No specific batch</option>{data.batches.filter((b) => b.product_id === serialForm.product_id && b.warehouse_id === serialForm.warehouse_id).map((b) => <option key={b.id} value={b.id}>{b.batch_number} · qty {b.quantity}</option>)}</select></label>
          <label className="block text-xs font-semibold text-slate-600">Serial number<input required minLength={1} maxLength={128} className={input + " mt-1"} value={serialForm.serial_number} onChange={(e) => setSerialForm((v) => ({ ...v, serial_number: e.target.value }))} placeholder="Manufacturer serial / IMEI"/></label>
          <label className="block text-xs font-semibold text-slate-600">Notes (optional)<input maxLength={1000} className={input + " mt-1"} value={serialForm.notes} onChange={(e) => setSerialForm((v) => ({ ...v, notes: e.target.value }))} placeholder="Condition, warranty or reference"/></label>
          <button type="submit" className={button} disabled={busy || !serialForm.product_id || !serialForm.warehouse_id || !serialForm.serial_number.trim()}>Register serial</button>
        </form>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-bold">Serial number register</h2><p className="mt-1 text-xs text-slate-500">Workspace-scoped unit history and controlled stock status transitions</p></div><table className="w-full min-w-[780px] text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Serial number","Product","Warehouse","Batch","Status","Change status"].map((x) => <th key={x} className="px-3 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{data.serials.map((x) => { const next = x.status === "available" || x.status === "returned" ? ["reserved","sold","damaged"] : x.status === "reserved" ? ["available","sold","damaged"] : ["available","returned"]; return <tr key={x.id}><td className="px-3 py-3 font-mono text-xs">{x.serial_number}</td><td className="px-3 py-3">{productMap.get(x.product_id)?.name || x.product_id}</td><td className="px-3 py-3">{data.warehouses.find((w) => w.id === x.warehouse_id)?.name || "—"}</td><td className="px-3 py-3">{data.batches.find((b) => b.id === x.batch_id)?.batch_number || "—"}</td><td className="px-3 py-3 capitalize">{x.status}</td><td className="px-3 py-3"><select aria-label={"Change status for " + x.serial_number} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs" value={x.status} disabled={busy} onChange={(e) => changeSerialStatus(x, e.target.value)}><option value={x.status}>{x.status}</option>{next.map((status) => <option key={status} value={status}>{status}</option>)}</select></td></tr>; })}</tbody></table>{!data.serials.length && <p className="p-8 text-center text-sm text-slate-500">No serialized units registered yet.</p>}</div>
    </>}

    {section === "movements" && <>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <label className="min-w-[190px] flex-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Search movement<input className={input + " mt-1"} value={movementQuery} onChange={(e) => setMovementQuery(e.target.value)} placeholder="Product, SKU or reference"/></label>
        <label className="min-w-[150px] text-[10px] font-semibold uppercase tracking-wide text-slate-400">Movement type<select className={input + " mt-1"} value={movementType} onChange={(e) => setMovementType(e.target.value)}><option value="all">All types</option>{movementTypes.map((type) => <option key={type} value={type}>{type.replaceAll("_"," ")}</option>)}</select></label>
        <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">From<input type="date" className={input + " mt-1"} value={movementFrom} onChange={(e) => setMovementFrom(e.target.value)}/></label>
        <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">To<input type="date" className={input + " mt-1"} value={movementTo} onChange={(e) => setMovementTo(e.target.value)}/></label>
        <button type="button" className={secondary} onClick={() => { setMovementQuery(""); setMovementType("all"); setMovementFrom(""); setMovementTo(""); }}>Clear filters</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><h2 className="text-sm font-bold">Stock movement ledger</h2><p className="text-xs text-slate-500">Chronological, read-only record of inventory changes</p></div><span className="text-xs font-semibold text-slate-500">{filteredMovements.length} records</span></div><table className="w-full min-w-[720px] text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{["Date & time","Product","Warehouse","Movement","Quantity change","Reference"].map((x)=><th key={x} className="whitespace-nowrap px-4 py-3 text-left">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filteredMovements.map((m)=><tr key={m.id} className="hover:bg-blue-50/30"><td className="whitespace-nowrap px-4 py-3 text-slate-500">{new Date(m.created_at).toLocaleString()}</td><td className="px-4 py-3 font-semibold">{productMap.get(m.product_id)?.name || m.product_id}</td><td className="px-4 py-3">{data.warehouses.find((w)=>w.id===m.warehouse_id)?.name || "—"}</td><td className="px-4 py-3 capitalize">{m.movement_type.replaceAll("_"," ")}</td><td className={`px-4 py-3 font-semibold tabular-nums ${Number(m.quantity_delta)>0 ? "text-emerald-700" : "text-rose-700"}`}>{Number(m.quantity_delta)>0?"+":""}{m.quantity_delta}</td><td className="px-4 py-3 font-mono text-xs text-slate-400">{m.reference_type || "—"}</td></tr>)}</tbody></table>{!filteredMovements.length && <p className="p-8 text-center text-sm text-slate-500">No movements match these filters.</p>}</div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-4 py-3"><h3 className="text-sm font-bold">Batch & expiry register</h3><p className="text-xs text-slate-500">Received batches and their remaining quantities</p></div><table className="w-full min-w-[520px] text-sm"><thead className="bg-[#F8F7FC] text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3 text-left">Product</th><th className="px-4 py-3 text-left">Batch</th><th className="px-4 py-3 text-right">Quantity</th><th className="px-4 py-3 text-left">Expiry</th></tr></thead><tbody className="divide-y divide-slate-100">{data.batches.map((b)=><tr key={b.id} className="hover:bg-blue-50/30"><td className="px-4 py-3 font-medium">{productMap.get(b.product_id)?.name || b.product_id}</td><td className="px-4 py-3">{b.batch_number}</td><td className="px-4 py-3 text-right tabular-nums">{b.quantity}</td><td className="px-4 py-3">{b.expires_on || "—"}</td></tr>)}</tbody></table>{!data.batches.length && <p className="p-6 text-center text-sm text-slate-500">No batch records yet.</p>}</div>
    </>}
  </section>;
}
