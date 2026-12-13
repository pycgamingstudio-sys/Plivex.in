import { calculateIndiaInvoiceLines } from "./india-invoice-math.mjs";

const field = value => String(value ?? "").trim();
const minor = value => value === null || value === undefined ? null : Math.round(Number(value)*100);

export function normalizeGstr1LedgerSource(doc) {
  const { original } = doc;
  const snapshot = original.snapshot || {};
  const taxConfig = snapshot.globalTax || snapshot.gst || {};
  const buyer = snapshot.client || snapshot.buyer || {};
  const seller = snapshot.business || snapshot.seller || {};
  const pos = field(taxConfig.placeOfSupply || snapshot.place_of_supply || snapshot.placeOfSupply).replace(/^IN-/, "");
  const sellerGstin = seller.gstin || seller.tax_registration_number || snapshot.globalTaxProfileSnapshot?.registrationNumber;
  const buyerGstin = buyer.gstin || buyer.tax_registration_number || "";
  const base = {id:doc.id, number:doc.number,date:doc.date,currency:doc.currency,noteType:doc.noteType,journalId:doc.journalId,pos, sellerGstin, buyerGstin, buyerName: original.buyerName, totalMinor:minor(doc.total),
    journalTaxMinor:minor(doc.journalTax), journalTotalMinor:minor(doc.journalTotal), originalInvoiceMinor:minor(original.total),
    specialSupply: taxConfig.reverseCharge === true || !!taxConfig.ecommerceGstin || ["export", "sez", "exempt", "nil_rated"].includes(taxConfig.taxTreatment) };
  if (doc.noteType) return {...base, lines: []};
  try {
    const calculated = calculateIndiaInvoiceLines({items:original.items,invoiceSubtotal:original.subtotal,
      discountType:original.discountType === "flat" ? "flat" : "percent",discount:original.discount,invoiceTaxRate:original.taxRate});
    const inter = original.taxMode === "igst";
    return {...base, savedComponents: [minor(original.igst),minor(original.cgst),minor(original.sgst)], lines:calculated.lines.map(line => {
      const tax = minor(line.tax_amount);
      const central = inter ? 0 : Math.round(tax / 2);
      return { hsn:line.hsn_sac_code, uqc:line.unit_code, description:line.description, quantity:Number(line.quantity),
        rate:line.tax_rate, taxableMinor:minor(line.taxable_value), igstMinor:inter ? tax : 0, cgstMinor:central, sgstMinor:inter ? 0 : tax-central, cessMinor:0 };
    })};
  } catch { return {...base, lines: []}; }
}
