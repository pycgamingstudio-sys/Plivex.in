// Paddle's catalog price can include tax. The order stores the net subtotal
// expected by the webhook, while the checkout shows the customer-facing total.
export function paddleTransactionAmounts(transaction, { priceId, currency, catalogMinor }) {
  const minorUnits = (value) => {
    if (typeof value !== "string" && typeof value !== "number") return null;
    const text = String(value);
    return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
  };

  const items = transaction?.items;
  if (!Array.isArray(items) || items.length !== 1 || transaction.currency_code !== currency) return null;
  const [{ quantity, price }] = items;
  if (quantity !== 1 || price?.id !== priceId || price?.unit_price?.currency_code !== currency
    || minorUnits(price.unit_price.amount) !== catalogMinor) return null;

  const totals = transaction.details?.totals;
  const subtotal = minorUnits(totals?.subtotal);
  const tax = minorUnits(totals?.tax);
  const discount = minorUnits(totals?.discount);
  const total = minorUnits(totals?.total);
  if (subtotal === null || subtotal <= 0 || tax === null || discount !== 0 || total !== subtotal + tax) return null;

  const mode = price.tax_mode;
  const inclusive = mode === "internal" || mode === "location" || mode === "account_setting";
  const exclusive = mode === "external" || mode === "location" || mode === "account_setting";
  if (!(inclusive && total === catalogMinor) && !(exclusive && subtotal === catalogMinor)) return null;
  return { subtotal, total };
}
