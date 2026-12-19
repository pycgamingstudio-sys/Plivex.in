import { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney, amountInWords } from "@/lib/currency";
import { getCountryByCode } from "@/global/countries/country-registry.js";
import { getCountryExperience } from "@/global/countries/country-experience.js";
import { InvoiceDesign } from "@/components/invoice/designs";
import { dateLabel } from "@/lib/invoice-document-utils.js";

export const INVOICE_WIDTH = 794;

function ScaledPreview({ children }) {
  const wrapRef = useRef(null);
  const innerRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(undefined);
  useEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return undefined;
    const update = () => {
      const available = wrap.clientWidth;
      if (!available) return; // hidden tab — measure again when it becomes visible
      const next = Math.min(1, available / INVOICE_WIDTH);
      setScale(next);
      setHeight(Math.ceil(inner.offsetHeight * next));
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (observer) { observer.observe(wrap); observer.observe(inner); }
    window.addEventListener("resize", update);
    return () => { if (observer) observer.disconnect(); window.removeEventListener("resize", update); };
  }, []);
  return (
    <div ref={wrapRef} className="preview-scale-wrap w-full overflow-hidden" style={{ height }}>
      <div ref={innerRef} className="preview-scale-inner" style={{ width: INVOICE_WIDTH, transform: `scale(${scale})`, transformOrigin: "top left" }}>{children}</div>
    </div>
  );
}

export function InvoicePreview({ invoice, design }) {
  const invoiceCountry = invoice.workspaceCountryCode || invoice.globalTaxProfileSnapshot?.countryCode || "";
  const invoiceLocale = invoice.globalTaxProfileSnapshot?.localeCode || invoice.workspaceLocaleCode || getCountryExperience(invoiceCountry)?.defaultLocale || getCountryByCode(invoiceCountry)?.locales?.[0] || "en";
  const invoiceMoney = (value, currency) => formatMoney(value, currency, invoiceLocale);
  const invoiceDateLabel = (value, locale) => dateLabel(value, locale || invoiceLocale);
  const subtotal = useMemo(() => invoice.items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0), 0), [invoice.items]);
  const discount = Number(invoice.discount) || 0;
  const discountValue = invoice.discountType === "percent" ? subtotal * Math.max(0, discount) / 100 : Math.max(0, discount);
  const taxable = Math.max(0, subtotal - discountValue);
  const taxValue = useMemo(() => invoice.items.reduce((sum, item) => {
    const itemSubtotal = Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0);
    const itemDiscount = subtotal > 0 ? discountValue * (itemSubtotal / subtotal) : 0;
    return sum + Math.max(0, itemSubtotal - itemDiscount) * Math.max(0, item.gstRate ?? invoice.taxRate) / 100;
  }, 0), [discountValue, invoice.items, invoice.taxRate, subtotal]);
  const globalCalculation = invoice.globalTaxCalculation?.ok && invoice.globalTaxCalculation.status !== "india_legacy" ? invoice.globalTaxCalculation : null;
  const isGlobalInvoice = invoice.globalTaxCalculation && invoice.globalTaxCalculation.status !== "india_legacy";
  const renderedTaxValue = globalCalculation ? globalCalculation.taxMinor / 100 : isGlobalInvoice ? 0 : taxValue;
  const renderedTotal = globalCalculation ? globalCalculation.totalMinor / 100 : isGlobalInvoice ? taxable : taxable + taxValue;
  const upiId = invoice.shareUpiPayment === true ? (invoice.upiId || "").trim() : "";
  const upiValid = invoiceCountry === "IN" && Boolean(upiId) && /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-_]{1,64}$/.test(upiId);
  const upiUri = upiValid ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(invoice.business.name || "Business")}&am=${renderedTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Invoice ${invoice.number || ""}`)}` : "";
  const qrUrl = upiValid ? `https://quickchart.io/qr?size=600&margin=2&ecLevel=Q&text=${encodeURIComponent(upiUri)}` : "";
  return (
    <div className="p-2 sm:p-4">
      <ScaledPreview>
      <div data-testid="invoice-preview" className="relative print-invoice w-[794px] overflow-hidden bg-white text-[#28263a] shadow-[0_18px_60px_rgba(34,31,62,0.12)]">
        {invoice.documentStatus === "draft" && <div className="bg-amber-50 text-center px-3 py-2 text-[14px] font-black tracking-widest text-amber-700">DRAFT · NOT ISSUED</div>}
        <InvoiceDesign
          design={design}
          invoice={invoice}
          subtotal={subtotal}
          discount={discount}
          discountValue={discountValue}
          taxValue={renderedTaxValue}
          total={renderedTotal}
          upiValid={upiValid}
          qrUrl={qrUrl}
          money={invoiceMoney}
          dateLabel={invoiceDateLabel}
          amountInWords={amountInWords}
        />
        {globalCalculation?.taxDisclosure && globalCalculation.status !== "not_applicable" && globalCalculation.treatment && !["standard","standard-rated"].includes(globalCalculation.treatment) && (
          <div data-testid="global-tax-treatment-disclosure" className="mx-10 mb-8 mt-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3 text-[14px] leading-5 text-[#374151]">
            <p className="font-semibold text-[#1F2937]">
              Tax treatment: {String(globalCalculation.treatment || "standard").replace(/-/g, " ")}
            </p>
            <p>{globalCalculation.taxDisclosure}</p>
            {globalCalculation.taxCategory && <p className="mt-1 text-[#6B7280]">Supply category: {globalCalculation.taxCategory}</p>}
          </div>
        )}
      </div>
      </ScaledPreview>
    </div>
  );
}

