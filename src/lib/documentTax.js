// A suggested mode never constitutes a seller's confirmation.
export function documentTax(invoice, profile) {
  const countryCode = profile.countryCode;
  const current = invoice.globalTax || {};
  const registered = countryCode === "IN"
    ? Boolean(invoice.business?.gstin?.trim() || profile.registrationNumber)
    : profile.registrationStatus !== "unregistered";
  const taxMode = current.taxMode || (registered ? "taxable" : "no_tax");
  return {
    ...current, countryCode: current.countryCode || countryCode, taxMode,
    noTaxConfirmed: taxMode === "no_tax" && current.countryCode === countryCode && current.noTaxConfirmed === true,
  };
}

export function indiaPreview(invoice, globalTax) {
  const commercial = globalTax.taxMode === "no_tax";
  return {
    globalTax: { ...globalTax, indiaSupplyType: invoice.taxMode === "igst" ? "INTER" : "INTRA" }, globalTaxCalculation: null, globalTaxProfileSnapshot: null,
    documentStatus: invoice.documentStatus === "issued" ? "issued" : "draft",
    documentType: commercial ? "commercial_invoice" : "tax_invoice",
    taxLabel: commercial ? "No GST charged" : "",
    ...(commercial ? {
      business: { ...invoice.business, gstin: "" },
      items: invoice.items.map(item => ({ ...item, gstRate: 0 })),
      taxRate: 0,
    } : {}),
  };
}

export function quoteTaxContext(context, countryCode) {
  if (!context || context.countryCode !== countryCode) return null;
  // Quotation JSON is user-editable. Never restore approvals or resolved rates.
  if (context.taxMode === "no_tax") return { countryCode, taxMode: "no_tax", noTaxConfirmed: false };
  if (context.taxMode !== "taxable") return null;
  const destination = context.destinationJurisdiction || {};
  return {
    countryCode, taxMode: "taxable", priceMode: "exclusive",
    mode: ["US","CA"].includes(countryCode) ? "manual" : "automatic",
    destinationJurisdiction: Object.fromEntries(["state","province","city","county","postalCode"]
      .filter(key => typeof destination[key] === "string").map(key => [key, destination[key]])),
    placeOfSupply: typeof context.placeOfSupply === "string" ? context.placeOfSupply : "",
    indiaSupplyType: context.indiaSupplyType,
  };
}
