const asRows = (value) => Array.isArray(value) ? value : [];
const clean = (value, limit = 180) => {
  const text = String(value ?? "").trim();
  return text && text.length <= limit ? text : "";
};
const normalized = (value) => clean(value, 240).toLowerCase().replace(/\s+/g, " ");
const firstId = (row, fields) => {
  for (const field of fields) {
    const value = clean(row?.[field], 180);
    if (value) return value;
  }
  return "";
};
const firstLabel = (row, fields, fallback) => {
  for (const field of fields) {
    const value = clean(row?.[field], 180);
    if (value) return value;
  }
  return fallback;
};

/**
 * Build a bounded relationship index from already-authorized workspace
 * snapshots. This helper never queries data or grants access; callers must
 * pass only context retrieved through the current user's existing RLS/RPC
 * boundaries. Missing links are not evidence that a relationship does not
 * exist because source lists are intentionally capped.
 */
export function buildNovaRelationshipGraph({
  liveContext = null,
  globalBusinessContext = null,
  maxEdges = 120,
} = {}) {
  const edgeLimit = Math.max(1, Math.min(250, Number.isInteger(maxEdges) ? maxEdges : 120));
  const edges = [];
  const seen = new Set();
  let truncated = false;
  const coverage = {
    workspace_records: 0,
    workspace_aggregate_records: 0,
  };

  const addEdge = (scope, fromType, fromId, fromLabel, relation, toType, toId, toLabel) => {
    if (edges.length >= edgeLimit) {
      truncated = true;
      return;
    }
    const leftId = clean(fromId);
    const rightId = clean(toId);
    const leftLabel = clean(fromLabel);
    const rightLabel = clean(toLabel);
    if (!leftId || !rightId || !leftLabel || !rightLabel) return;
    const from = { type: fromType, id: scope + ":" + fromType + ":" + leftId, label: leftLabel };
    const to = { type: toType, id: scope + ":" + toType + ":" + rightId, label: rightLabel };
    const key = from.id + "|" + relation + "|" + to.id;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ from, relation, to });
  };

  const records = liveContext?.records || {};
  const invoices = asRows(records.invoices);
  const clients = asRows(records.clients);
  const stock = asRows(records.stock);
  const warehouses = asRows(records.warehouses);
  const purchaseOrders = asRows(records.purchase_orders);
  const receipts = asRows(records.recent_purchase_receipts);
  const batches = asRows(records.recent_inventory_batches);
  const transfers = asRows(records.recent_stock_transfers);
  const leads = asRows(records.leads);
  const leadActivities = asRows(records.lead_activities);
  const invoiceItems = asRows(records.invoice_items);
  const reminders = asRows(records.invoice_reminder_events);
  const allocations = asRows(records.invoice_stock_allocations);
  const receiptItems = asRows(records.purchase_receipt_items);
  const transferItems = transfers.flatMap((item) => asRows(item?.items).map((line) => ({ ...line, transfer_id: line?.transfer_id || item?.id })));

  coverage.workspace_records = invoices.length + clients.length + stock.length + warehouses.length
    + purchaseOrders.length + receipts.length + batches.length + transfers.length + leads.length
    + leadActivities.length + invoiceItems.length + reminders.length + allocations.length + receiptItems.length
    + purchaseOrders.reduce((count, row) => count + asRows(row?.items).length, 0) + transferItems.length;

  const clientById = new Map();
  const clientNameIndex = new Map();
  for (const client of clients) {
    const id = firstId(client, ["id", "client_id"]);
    const label = firstLabel(client, ["company", "name"], "Client");
    if (id) clientById.set(id, label);
    const key = normalized(client?.name || client?.company);
    if (key) {
      const current = clientNameIndex.get(key);
      clientNameIndex.set(key, current === undefined ? { id, label } : null);
    }
  }
  const invoiceIds = new Set(invoices.map((row) => firstId(row, ["id", "invoice_id"])).filter(Boolean));
  const stockById = new Map(stock.map((row) => [firstId(row, ["id", "stock_id"]), firstLabel(row, ["name", "sku"], "Stock item")]).filter(([id]) => id));
  const warehouseById = new Map(warehouses.map((row) => [firstId(row, ["id", "warehouse_id"]), firstLabel(row, ["name", "code"], "Warehouse")]).filter(([id]) => id));
  const purchaseItemIds = new Map();
  const receiptIds = new Set(receipts.map((row) => firstId(row, ["id", "receipt_id"])).filter(Boolean));

  for (const invoice of invoices) {
    const invoiceId = firstId(invoice, ["id", "invoice_id"]);
    if (!invoiceId) continue;
    const invoiceLabel = firstLabel(invoice, ["number", "invoice_number", "client_name"], "Invoice");
    const clientId = firstId(invoice, ["client_id"]);
    if (clientId && clientById.has(clientId)) {
      addEdge("workspace", "invoice", invoiceId, invoiceLabel, "billed_to", "client", clientId, clientById.get(clientId));
    } else {
      const match = clientNameIndex.get(normalized(invoice?.client_name));
      if (match?.id) addEdge("workspace", "invoice", invoiceId, invoiceLabel, "billed_to", "client", match.id, match.label);
    }
  }

  for (const item of invoiceItems) {
    const itemId = firstId(item, ["id", "invoice_item_id"]);
    const invoiceId = firstId(item, ["invoice_id"]);
    if (itemId && invoiceIds.has(invoiceId)) {
      addEdge("workspace", "invoice_item", itemId, firstLabel(item, ["description"], "Invoice line"), "line_of", "invoice", invoiceId, "Invoice " + invoiceId.slice(0, 8));
    }
  }
  for (const reminder of reminders) {
    const id = firstId(reminder, ["id", "reminder_id"]);
    const invoiceId = firstId(reminder, ["invoice_id"]);
    if (id && invoiceIds.has(invoiceId)) {
      addEdge("workspace", "invoice_reminder", id, firstLabel(reminder, ["stage", "status"], "Reminder"), "reminds_about", "invoice", invoiceId, "Invoice " + invoiceId.slice(0, 8));
    }
  }
  for (const allocation of allocations) {
    const id = firstId(allocation, ["id", "allocation_id"]);
    const invoiceId = firstId(allocation, ["invoice_id"]);
    const stockId = firstId(allocation, ["stock_id"]);
    if (id && invoiceIds.has(invoiceId)) {
      addEdge("workspace", "invoice_stock_allocation", id, "Invoice stock allocation", "allocated_to_invoice", "invoice", invoiceId, "Invoice " + invoiceId.slice(0, 8));
    }
    if (id && stockId && stockById.has(stockId)) {
      addEdge("workspace", "invoice_stock_allocation", id, "Invoice stock allocation", "reserves_stock", "stock_item", stockId, stockById.get(stockId));
    }
  }

  for (const order of purchaseOrders) {
    const orderId = firstId(order, ["id", "purchase_order_id"]);
    if (!orderId) continue;
    const orderLabel = firstLabel(order, ["supplier_reference", "supplier_name"], "Purchase order");
    const supplier = clean(order?.supplier_name, 180);
    if (supplier) {
      addEdge("workspace", "purchase_order", orderId, orderLabel, "supplier_name_recorded_on_order", "supplier_reference", normalized(supplier), supplier);
    }
    for (const item of asRows(order?.items)) {
      const itemId = firstId(item, ["id", "purchase_order_item_id"]);
      const stockId = firstId(item, ["stock_id"]);
      if (!itemId) continue;
      purchaseItemIds.set(itemId, firstLabel(item, ["stock_name", "description"], "Purchase order line"));
      addEdge("workspace", "purchase_order", orderId, orderLabel, "contains", "purchase_order_item", itemId, purchaseItemIds.get(itemId));
      if (stockId && stockById.has(stockId)) {
        addEdge("workspace", "purchase_order_item", itemId, purchaseItemIds.get(itemId), "orders_stock_item", "stock_item", stockId, stockById.get(stockId));
      }
    }
  }

  for (const receipt of receipts) {
    const receiptId = firstId(receipt, ["id", "receipt_id"]);
    const orderId = firstId(receipt, ["purchase_order_id"]);
    if (receiptId && orderId && purchaseOrders.some((row) => firstId(row, ["id", "purchase_order_id"]) === orderId)) {
      addEdge("workspace", "purchase_receipt", receiptId, "Goods receipt", "receives_against", "purchase_order", orderId, "Purchase order " + orderId.slice(0, 8));
    }
  }
  for (const item of receiptItems) {
    const itemId = firstId(item, ["id", "receipt_item_id"]);
    const receiptId = firstId(item, ["receipt_id"]);
    const orderItemId = firstId(item, ["purchase_order_item_id"]);
    const stockId = firstId(item, ["stock_id"]);
    if (!itemId) continue;
    if (receiptIds.has(receiptId)) {
      addEdge("workspace", "purchase_receipt_item", itemId, "Received line", "part_of_receipt", "purchase_receipt", receiptId, "Goods receipt " + receiptId.slice(0, 8));
    }
    if (purchaseItemIds.has(orderItemId)) {
      addEdge("workspace", "purchase_receipt_item", itemId, "Received line", "fulfills_order_line", "purchase_order_item", orderItemId, purchaseItemIds.get(orderItemId));
    }
    if (stockId && stockById.has(stockId)) {
      addEdge("workspace", "purchase_receipt_item", itemId, "Received line", "adds_stock_item", "stock_item", stockId, stockById.get(stockId));
    }
  }

  for (const batch of batches) {
    const batchId = firstId(batch, ["id", "batch_id"]);
    const stockId = firstId(batch, ["stock_id"]);
    const warehouseId = firstId(batch, ["warehouse_id"]);
    if (!batchId) continue;
    if (stockId && stockById.has(stockId)) {
      addEdge("workspace", "inventory_batch", batchId, firstLabel(batch, ["batch_number"], "Inventory batch"), "batch_of", "stock_item", stockId, stockById.get(stockId));
    }
    if (warehouseId && warehouseById.has(warehouseId)) {
      addEdge("workspace", "inventory_batch", batchId, firstLabel(batch, ["batch_number"], "Inventory batch"), "stored_at", "warehouse", warehouseId, warehouseById.get(warehouseId));
    }
  }

  for (const transfer of transfers) {
    const transferId = firstId(transfer, ["id", "transfer_id"]);
    if (!transferId) continue;
    const label = "Stock transfer " + transferId.slice(0, 8);
    const fromId = firstId(transfer, ["from_warehouse_id"]);
    const toId = firstId(transfer, ["to_warehouse_id"]);
    if (fromId && warehouseById.has(fromId)) addEdge("workspace", "stock_transfer", transferId, label, "moves_from", "warehouse", fromId, warehouseById.get(fromId));
    if (toId && warehouseById.has(toId)) addEdge("workspace", "stock_transfer", transferId, label, "moves_to", "warehouse", toId, warehouseById.get(toId));
  }
  for (const item of transferItems) {
    const transferId = firstId(item, ["transfer_id"]);
    const sourceId = firstId(item, ["source_stock_id"]);
    const destinationId = firstId(item, ["destination_stock_id"]);
    const itemLabel = firstLabel(item, ["stock_name"], "Transferred stock line");
    if (!transferId || !transfers.some((row) => firstId(row, ["id", "transfer_id"]) === transferId)) continue;
    if (sourceId && stockById.has(sourceId)) addEdge("workspace", "stock_transfer", transferId, "Stock transfer " + transferId.slice(0, 8), "moves_stock_from", "stock_item", sourceId, stockById.get(sourceId));
    if (destinationId && stockById.has(destinationId)) addEdge("workspace", "stock_transfer", transferId, "Stock transfer " + transferId.slice(0, 8), "moves_stock_to", "stock_item", destinationId, stockById.get(destinationId));
  }

  const leadIds = new Set(leads.map((row) => firstId(row, ["id", "lead_id"])).filter(Boolean));
  for (const activity of leadActivities) {
    const activityId = firstId(activity, ["id", "activity_id"]);
    const leadId = firstId(activity, ["lead_id"]);
    if (activityId && leadIds.has(leadId)) {
      addEdge("workspace", "lead_activity", activityId, firstLabel(activity, ["activity_type"], "Lead activity"), "activity_for", "lead", leadId, "Lead " + leadId.slice(0, 8));
    }
  }

  const aggregate = globalBusinessContext || {};
  const aggregateInvoices = asRows(aggregate.invoices);
  const aggregateClients = asRows(aggregate.clients);
  const products = asRows(aggregate.products);
  const stockLevels = asRows(aggregate.stock_levels);
  const aggregateWarehouses = asRows(aggregate.warehouses);
  const warehouseStockLevels = asRows(aggregate.warehouse_stock_levels);
  const approvals = asRows(aggregate.approvals);
  const expenses = asRows(aggregate.expenses);
  coverage.workspace_aggregate_records = aggregateInvoices.length + aggregateClients.length + products.length
    + stockLevels.length + aggregateWarehouses.length + warehouseStockLevels.length + approvals.length + expenses.length;

  const aggregateClientNames = new Map();
  for (const client of aggregateClients) {
    const id = firstId(client, ["id", "client_id"]);
    const name = firstLabel(client, ["name", "company"], "Client");
    const key = normalized(client?.name || client?.company);
    if (key) {
      const current = aggregateClientNames.get(key);
      aggregateClientNames.set(key, current === undefined ? { id, name } : null);
    }
  }
  for (const invoice of aggregateInvoices) {
    const id = firstId(invoice, ["id", "invoice_id"]);
    if (!id) continue;
    const label = firstLabel(invoice, ["invoice_number", "number", "client_name"], "Invoice");
    const clientId = firstId(invoice, ["client_id"]);
    if (clientId) {
      const client = aggregateClients.find((row) => firstId(row, ["id", "client_id"]) === clientId);
      if (client) addEdge("workspace_aggregate", "invoice", id, label, "billed_to", "client", clientId, firstLabel(client, ["name", "company"], "Client"));
    } else {
      const match = aggregateClientNames.get(normalized(invoice?.client_name));
      if (match?.id) addEdge("workspace_aggregate", "invoice", id, label, "billed_to", "client", match.id, match.name);
    }
  }

  const productById = new Map(products.map((row) => [firstId(row, ["id", "product_id"]), firstLabel(row, ["name", "sku"], "Product")]).filter(([id]) => id));
  const warehouseByIdAggregate = new Map(aggregateWarehouses.map((row) => [firstId(row, ["id", "warehouse_id"]), firstLabel(row, ["name", "code"], "Warehouse")]).filter(([id]) => id));
  for (const level of stockLevels) {
    const productId = firstId(level, ["product_id", "id"]);
    const levelId = firstId(level, ["id"]) || productId;
    if (productId && productById.has(productId)) {
      addEdge("workspace_aggregate", "stock_level", levelId, "Stock level", "quantity_for_product", "product", productId, productById.get(productId));
    }
  }
  for (const level of warehouseStockLevels) {
    const productId = firstId(level, ["product_id"]);
    const warehouseId = firstId(level, ["warehouse_id"]);
    const levelId = firstId(level, ["id"]) || (warehouseId + ":" + productId);
    if (productId && productById.has(productId)) {
      addEdge("workspace_aggregate", "warehouse_stock_level", levelId, "Warehouse stock level", "quantity_for_product", "product", productId, productById.get(productId));
    }
    if (warehouseId && warehouseByIdAggregate.has(warehouseId)) {
      addEdge("workspace_aggregate", "warehouse_stock_level", levelId, "Warehouse stock level", "stored_at", "warehouse", warehouseId, warehouseByIdAggregate.get(warehouseId));
    }
  }
  const aggregateInvoiceIds = new Set(aggregateInvoices.map((row) => firstId(row, ["id", "invoice_id"])).filter(Boolean));
  const aggregateExpenseIds = new Set(expenses.map((row) => firstId(row, ["id", "expense_id"])).filter(Boolean));
  for (const approval of approvals) {
    const id = firstId(approval, ["id", "request_id"]);
    const resourceId = firstId(approval, ["resource_id"]);
    const resourceType = normalized(approval?.resource_type);
    if (!id || !resourceId) continue;
    if (resourceType.includes("invoice") && aggregateInvoiceIds.has(resourceId)) {
      addEdge("workspace_aggregate", "approval", id, "Approval request", "reviews", "invoice", resourceId, "Invoice " + resourceId.slice(0, 8));
    } else if (resourceType.includes("expense") && aggregateExpenseIds.has(resourceId)) {
      addEdge("workspace_aggregate", "approval", id, "Approval request", "reviews", "expense", resourceId, "Expense " + resourceId.slice(0, 8));
    }
  }

  return {
    scope: "authenticated_workspace_context",
    completeness: "bounded_recent_context",
    edge_count: edges.length,
    truncated,
    coverage,
    note: "Edges are derived only from records already loaded for this signed-in workspace. The source lists are capped; a missing edge does not prove that a relationship does not exist. This graph is context for explanation only and never authorizes a write.",
    edges,
  };
}
