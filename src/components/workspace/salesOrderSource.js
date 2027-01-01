export const blankItem = () => ({description:"",quantity:"1",unitPrice:"0",taxRate:"0",stockId:""});

export function emptyOrder() {
  return { clientName: "", clientId: "", quotationId: "", expectedDate: "",
    billingAddress: "", shippingAddress: "", notes: "", items: [blankItem()] };
}

export function switchOrderSource(current, quote, currency) {
  if (!quote) return current.manualDraft || emptyOrder();
  if (quote.currency_code && quote.currency_code.toUpperCase() !== currency.toUpperCase()) return current;
  const form = emptyOrder();
  return {
    ...form,
    manualDraft: current.manualDraft || current,
    quotationId: quote.id,
    clientId: quote.client_id || "",
    clientName: quote.client_name || "",
    items: Array.isArray(quote.items) && quote.items.length ? quote.items.map(item => ({
      description: item.description || "",
      quantity: String(item.quantity ?? 1),
      unitPrice: String(item.rate ?? item.unit_price ?? 0),
      taxRate: String(item.tax_rate ?? quote.tax_rate ?? 0),
      stockId: ""
    })) : form.items
  };
}
