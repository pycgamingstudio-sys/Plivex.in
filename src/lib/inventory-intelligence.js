const number = (value) => Number(value || 0);
const dayMs = 86400000;
const dateKey = (value) => String(value || "").slice(0, 10);

export function buildInventoryIntelligence({ stock = [], movements = [], orders = [], orderItems = [], suppliers = [], now = new Date() }) {
  const since30 = new Date(now.getTime() - 30 * dayMs);
  const since90 = new Date(now.getTime() - 90 * dayMs);
  const recent = movements.filter((movement) => movement.created_at && new Date(movement.created_at) >= since90);
  const movementByStock = new Map();

  recent.forEach((movement) => {
    const rows = movementByStock.get(movement.stock_id) || [];
    rows.push(movement);
    movementByStock.set(movement.stock_id, rows);
  });

  const reorder = stock.map((item) => {
    const sold30 = (movementByStock.get(item.id) || []).filter((movement) =>
      new Date(movement.created_at) >= since30 && number(movement.quantity_delta) < 0
      && ["sales_dispatch", "sale", "sales", "order_fulfilment"].includes(movement.movement_type)
    ).reduce((sum, movement) => sum + Math.abs(number(movement.quantity_delta)), 0);
    const daily = sold30 / 30;
    const threshold = Math.max(number(item.low_stock), daily * 14);
    const target = Math.ceil(daily * 30 + number(item.low_stock));
    return { ...item, sold30, daily, threshold, suggested: Math.max(0, target - number(item.quantity)), daysCover: daily > 0 ? number(item.quantity) / daily : null };
  }).filter((item) => item.suggested > 0)
    .sort((a, b) => b.suggested * number(b.purchase_cost) - a.suggested * number(a.purchase_cost));

  const supplierStats = suppliers.map((supplier) => {
    const supplierOrders = orders.filter((order) => order.supplier_id === supplier.id);
    const completed = supplierOrders.filter((order) => ["received", "completed", "closed"].includes(String(order.status).toLowerCase()));
    const overdue = supplierOrders.filter((order) => order.expected_date && order.expected_date < dateKey(now)
      && !["received", "completed", "closed", "cancelled"].includes(String(order.status).toLowerCase()));
    const value = supplierOrders.reduce((sum, order) => sum + orderItems.filter((line) => line.purchase_order_id === order.id)
      .reduce((lineSum, line) => lineSum + number(line.quantity_ordered) * number(line.unit_cost), 0), 0);
    return { ...supplier, orderCount: supplierOrders.length, deliveredCount: completed.length, overdueCount: overdue.length, value };
  }).sort((a, b) => a.overdueCount - b.overdueCount || b.deliveredCount - a.deliveredCount || b.orderCount - a.orderCount);

  const anomalies = [];
  movementByStock.forEach((rows, stockId) => {
    const negative = rows.filter((movement) => number(movement.quantity_delta) < 0);
    if (negative.length < 4) return;
    const values = negative.map((movement) => Math.abs(number(movement.quantity_delta))).sort((a, b) => a - b);
    const median = values[Math.floor(values.length / 2)] || 0;
    negative.filter((movement) => median > 0 && Math.abs(number(movement.quantity_delta)) >= Math.max(median * 5, median + 10))
      .forEach((movement) => anomalies.push({ ...movement, stockName: stock.find((item) => item.id === stockId)?.name || "Stock item", median }));
  });
  anomalies.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return {
    reorder, supplierStats, anomalies, recentCount: recent.length,
    totalValue: stock.reduce((sum, item) => sum + number(item.quantity) * number(item.purchase_cost), 0),
    lowCount: stock.filter((item) => number(item.quantity) <= number(item.low_stock)).length,
    openOrders: orders.filter((order) => !["received", "completed", "closed", "cancelled"].includes(String(order.status).toLowerCase())).length,
  };
}
