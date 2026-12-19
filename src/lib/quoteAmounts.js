function toMinor(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error("Use non-negative amounts with up to two decimal places.");
  const [whole, fraction = ""] = text.split(".");
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (minor > 9000000000000000n) throw new Error("Amount exceeds the supported limit.");
  return Number(minor);
}

export function quoteAmounts(form) {
  if (form.items.some(item => !String(item.rate ?? "").trim())) throw new Error("Enter a rate on each line.");
  const items = form.items.map(item => ({
    description: item.description.trim(),
    quantity: Number(item.quantity),
    unit_price_minor: toMinor(item.rate),
  }));
  const subtotalMinor = items.reduce((sum, item) => {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 1000000) {
      throw new Error("Enter a valid quantity for each quotation line.");
    }
    const scaledQuantity = Math.round(item.quantity * 10000);
    return sum + (BigInt(scaledQuantity) * BigInt(item.unit_price_minor) + 5000n) / 10000n;
  }, 0n);
  const discountBps = toMinor(form.pctDiscount);
  if (discountBps > 10000) throw new Error("Percentage discount cannot exceed 100%.");
  const discount = (subtotalMinor * BigInt(discountBps) + 5000n) / 10000n + BigInt(toMinor(form.flatDiscount));
  if (discount > subtotalMinor || discount > 9000000000000000n) {
    throw new Error("Discount cannot exceed the quotation subtotal.");
  }
  if (items.length > 500) throw new Error("Use at most 500 quotation lines.");
  if (!items.length || items.some(item => !item.description || item.quantity !== Math.round(item.quantity * 10000) / 10000))
    throw new Error("Enter a description and quantity with up to four decimal places on every line.");
  const shipping = toMinor(form.shipping);
  const total = subtotalMinor - discount + BigInt(shipping);
  if (subtotalMinor > 9000000000000000n || total > 9000000000000000n) throw new Error("Quotation amount exceeds the supported limit.");
  return { items, subtotal_minor: Number(subtotalMinor), discount_minor: Number(discount),
    shipping_minor: shipping, total_minor: Number(total), tax_minor: 0, tax_rate_bps: 0 };
}
