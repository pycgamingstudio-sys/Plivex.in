import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/api/backendClient";
import { RefreshCw, RotateCcw } from "lucide-react";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm";
const primary = "rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50";
const newReturnNumber = () => "RET-" + new Date().toISOString().slice(0,10).replaceAll("-","") + "-" + crypto.randomUUID().slice(0,8);

export default function WorkspaceSupplierPurchaseReturns({ user }) {
  const workspaceId = user?.workspace_id;
  const [receipts, setReceipts] = useState([]);
  const [returns, setReturns] = useState([]);
  const [receiptId, setReceiptId] = useState("");
  const [returnNumber, setReturnNumber] = useState(newReturnNumber);
  const [reason, setReason] = useState("");
  const [creditReference, setCreditReference] = useState("");
  const [creditAmount, setCreditAmount] = useState("");
  const [quantities, setQuantities] = useState({});
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canCreate = ["admin", "manager"].includes(user?.role);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    const { data, error } = await supabase.rpc("main_workspace_list_purchase_returns", { p_workspace_id: workspaceId });
    if (error) throw error;
    if (data?.ok !== true) throw new Error(data?.reason || "Supplier return register unavailable.");
    setReceipts(data.receipts || []);
    setReturns(data.returns || []);
  }, [workspaceId]);

  useEffect(() => {
    load().catch((e) => setError(e.message || "Could not load supplier returns."));
  }, [load]);

  const selectedReceipt = receipts.find((item) => item.id === receiptId) || null;
  const selectedLines = useMemo(() => (selectedReceipt?.lines || []).filter((line) => Number(line.available_quantity) > 0), [selectedReceipt]);

  const submit = async (event) => {
    event.preventDefault();
    if (!canCreate) return;
    const items = selectedLines
      .filter((line) => String(quantities[line.receipt_item_id] ?? "").trim() !== "")
      .map((line) => ({
        receipt_item_id: line.receipt_item_id,
        quantity: Number(quantities[line.receipt_item_id]),
        available: Number(line.available_quantity),
      }));
    if (!selectedReceipt || !items.length || items.some((item) => !Number.isFinite(item.quantity)
      || item.quantity <= 0 || item.quantity > item.available || Number(item.quantity.toFixed(4)) !== item.quantity)) {
      setError("Choose a receipt and enter a valid return quantity for at least one line.");
      return;
    }
    if (reason.trim().length < 3 || returnNumber.trim().length < 1) {
      setError("Enter a return number and a reason of at least 3 characters.");
      return;
    }
    if (creditAmount.trim() && (!Number.isFinite(Number(creditAmount)) || Number(creditAmount) < 0
      || Number(Number(creditAmount).toFixed(2)) !== Number(creditAmount))) {
      setError("Supplier credit amount must be a valid non-negative amount with up to 2 decimal places.");
      return;
    }

    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("main_workspace_create_purchase_return", {
        p_workspace_id: workspaceId,
        p_receipt_id: selectedReceipt.id,
        p_return_number: returnNumber.trim(),
        p_items: items.map(({ receipt_item_id, quantity }) => ({ receipt_item_id, quantity })),
        p_reason: reason.trim(),
        p_idempotency_key: requestKey,
        p_supplier_credit_note_reference: creditReference.trim() || null,
        p_supplier_credit_amount: creditAmount.trim() ? Number(creditAmount) : null,
      });
      if (error) throw error;
      if (data?.ok !== true) throw new Error(data?.reason || "Supplier return was rejected.");
      setNotice("Supplier return " + returnNumber.trim() + " recorded. Stock was reduced through the inventory movement ledger.");
      setReceiptId(""); setQuantities({}); setReason(""); setCreditReference(""); setCreditAmount("");
      setReturnNumber(newReturnNumber()); setRequestKey(crypto.randomUUID());
      await load();
    } catch (e) {
      setError(e.message || "Supplier return could not be recorded.");
    } finally {
      setBusy(false);
    }
  };

  if (!["admin", "manager", "storekeeper", "accountant"].includes(user?.role)) return null;

  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-2"><RotateCcw className="h-5 w-5 text-blue-700"/><div>
        <h3 className="text-base font-bold text-slate-900">Supplier purchase returns</h3>
        <p className="text-xs text-slate-500">Return received quantities to the supplier with receipt-level limits and an immutable stock movement record.</p>
      </div></div>
      <button type="button" className={secondary} disabled={busy} onClick={() => load().catch((e) => setError(e.message))}><RefreshCw className="mr-1 inline h-3.5 w-3.5"/>Refresh</button>
    </div>

    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}

    {canCreate && <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">Received purchase receipt
          <select required className={field + " mt-1"} value={receiptId} onChange={(e) => { setReceiptId(e.target.value); setQuantities({}); }}>
            <option value="">Choose a receipt</option>
            {receipts.map((receipt) => <option key={receipt.id} value={receipt.id}>{receipt.supplier_name} · {receipt.supplier_reference || receipt.id.slice(0,8)} · {new Date(receipt.received_at).toLocaleDateString()}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Return number
          <input required maxLength={100} className={field + " mt-1"} value={returnNumber} onChange={(e) => setReturnNumber(e.target.value)}/>
        </label>
      </div>

      {selectedReceipt && <div className="overflow-x-auto rounded-lg border border-slate-100">
        <table className="w-full min-w-[520px] text-xs">
          <thead className="bg-slate-50 text-left text-[10px] uppercase text-slate-500"><tr>
            <th className="px-3 py-2">Received item</th><th className="px-3 py-2 text-right">Received</th>
            <th className="px-3 py-2 text-right">Already returned</th><th className="px-3 py-2 text-right">Return now</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">{selectedLines.map((line) => <tr key={line.receipt_item_id}>
            <td className="px-3 py-2 font-semibold">{line.stock_name}<span className="block text-[10px] font-normal text-slate-400">{line.sku || "No SKU"}</span></td>
            <td className="px-3 py-2 text-right tabular-nums">{line.received_quantity}</td>
            <td className="px-3 py-2 text-right tabular-nums">{line.returned_quantity}</td>
            <td className="px-3 py-2 text-right"><input aria-label={"Return quantity for " + line.stock_name} className="w-28 rounded-md border border-slate-300 px-2 py-1.5 text-right" type="number" min="0" max={line.available_quantity} step="0.0001" placeholder={"Max " + line.available_quantity} value={quantities[line.receipt_item_id] ?? ""} onChange={(e) => setQuantities((current) => ({ ...current, [line.receipt_item_id]: e.target.value }))}/></td>
          </tr>)}</tbody>
        </table>
        {!selectedLines.length && <p className="p-3 text-xs text-slate-500">All receipt quantities have already been returned.</p>}
      </div>}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">Return reason
          <input required maxLength={500} className={field + " mt-1"} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged, incorrect or excess goods"/>
        </label>
        <label className="text-xs font-semibold text-slate-600">Supplier credit note reference (optional)
          <input maxLength={120} className={field + " mt-1"} value={creditReference} onChange={(e) => setCreditReference(e.target.value)} placeholder="Supplier-issued credit note number"/>
        </label>
        <label className="text-xs font-semibold text-slate-600">Supplier credit amount (optional)
          <input type="number" min="0" step="0.01" className={field + " mt-1"} value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} placeholder="Reference amount only"/>
        </label>
      </div>
      <p className="text-[10px] text-slate-500">The credit note fields are reference evidence only; this workflow does not post supplier payable or accounting journals.</p>
      <button type="submit" className={primary} disabled={busy || !selectedReceipt || !selectedLines.length}>{busy ? "Recording return…" : "Record supplier return"}</button>
    </form>}

    <div className="space-y-2">
      <h4 className="text-sm font-bold text-slate-900">Return history ({returns.length})</h4>
      {returns.map((item) => <article key={item.id} className="rounded-lg border border-slate-200 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div>
          <p className="text-sm font-semibold text-slate-900">{item.return_number} · {item.supplier_name}</p>
          <p className="text-xs text-slate-500">{item.reason} · {new Date(item.created_at).toLocaleString()}</p>
          {item.supplier_credit_note_reference && <p className="mt-1 text-xs text-slate-600">Supplier credit note: {item.supplier_credit_note_reference}{item.supplier_credit_amount != null ? " · " + item.supplier_credit_amount : ""}</p>}
        </div><span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">Stock returned</span></div>
        <p className="mt-2 text-xs text-slate-600">{(item.items || []).map((line) => line.stock_name + " × " + line.quantity).join(" · ")}</p>
      </article>)}
      {!returns.length && <p className="rounded-lg bg-slate-50 p-4 text-center text-xs text-slate-500">No supplier returns recorded yet.</p>}
    </div>
  </section>;
}
