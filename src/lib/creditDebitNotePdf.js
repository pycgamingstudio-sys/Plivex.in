import React from "react";
import { createRoot } from "react-dom/client";
import { InvoiceDesign } from "@/components/invoice/designs";
import { amountInWords } from "@/lib/currency";

const A4_WIDTH = 794;

export async function createCreditDebitNotePdfBlob({ note, invoice, business = {} }) {
  if (!note?.note_number || !invoice?.number) throw new Error("A saved note and its source invoice are required.");
  const currency = String(note.currency_code || invoice.currency || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("The note currency is missing or invalid.");
  const taxable = Number(note.taxable_amount || 0);
  const tax = Number(note.tax_amount || 0);
  const total = Number(note.amount || taxable + tax);
  if (![taxable, tax, total].every(Number.isFinite) || taxable < 0 || tax < 0 || total <= 0 || Math.abs(total - taxable - tax) > 0.02) {
    throw new Error("The saved note tax breakdown is invalid. Refresh the note before exporting.");
  }
  const isCredit = note.note_type === "credit";
  const title = isCredit ? "Credit Note" : "Debit Note";
  const taxRate = taxable > 0 ? tax / taxable * 100 : 0;
  const invoiceModel = {
    documentTitle: title,
    taxLabel: "Tax amount (source invoice basis)",
    documentSubtitle: `${isCredit ? "Receivable reduction" : "Receivable increase"} · ${String(note.status || "draft").toUpperCase()}`,
    issueDateLabel: "Note date",
    expiryDateLabel: "Source invoice",
    clientHeading: "Issued to",
    totalHeading: "Adjustment total",
    totalLabel: "Note total",
    business: {
      name: business.name || "Your business",
      email: business.email || "",
      phone: business.phone || "",
      gstin: business.gstin || "",
      address: business.address || "",
    },
    client: {
      name: invoice.client_name || "Customer",
      company: invoice.client_company || "",
      email: invoice.client_email || "",
      phone: invoice.client_phone || "",
      address: invoice.client_address || "",
      gstin: invoice.client_gstin || "",
    },
    logo: business.logo || "",
    number: note.note_number,
    issueDate: String(note.created_at || "").slice(0, 10),
    dueDate: invoice.number,
    currency,
    items: [{ id: note.id, description: String(note.reason || title), quantity: 1, rate: taxable, gstRate: taxRate }],
    taxRate,
    taxMode: "single",
    discountType: "fixed",
    discount: 0,
    notes: String(note.reason || ""),
    terms: `This ${title.toLowerCase()} is linked to source invoice ${invoice.number}.`,
    signature: "",
    globalTax: null,
    globalTaxProfileSnapshot: null,
  };
  const money = (value, code) => new Intl.NumberFormat("en", { style: "currency", currency: code || currency }).format(Number(value || 0));
  const stage = document.createElement("div");
  stage.style.cssText = `position:fixed;left:0;top:0;width:${A4_WIDTH}px;z-index:-1;pointer-events:none;background:#fff;`;
  document.body.appendChild(stage);
  const root = createRoot(stage);
  try {
    root.render(React.createElement("div", { className: "relative w-[794px] overflow-hidden bg-white text-[#28263a]", "data-testid": "credit-debit-note-pdf-preview" },
      React.createElement(InvoiceDesign, {
        design: "classic", invoice: invoiceModel, subtotal: taxable, discount: 0,
        discountValue: 0, taxValue: tax, total, upiValid: false, qrUrl: "", money,
        dateLabel: (value) => { const text = String(value || ""); return /^\\d{4}-\\d{2}-\\d{2}$/.test(text) ? new Date(`${text}T00:00:00`).toLocaleDateString("en") : text || "—"; },
        amountInWords: (value, code) => amountInWords(value, code),
      })));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (document.fonts?.ready) await document.fonts.ready;
    const preview = stage.firstElementChild;
    if (!preview) throw new Error("Note PDF preview could not be prepared.");
    await Promise.all([...preview.querySelectorAll("img")].map((img) => img.decode?.().catch(() => undefined)));
    const html2canvasModule = await import("html2canvas");
    const { jsPDF } = await import("jspdf");
    const canvas = await html2canvasModule.default(preview, { scale: 2, useCORS: true, backgroundColor: "#fff", logging: false, windowWidth: A4_WIDTH, imageTimeout: 5000 });
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    pdf.setProperties({ title: `Plivex ${title} ${note.note_number}`, subject: title, creator: "Plivex — Smart Invoicing & Business OS", author: business.name || "Plivex" });
    const pageWidth = pdf.internal.pageSize.getWidth(), pageHeight = pdf.internal.pageSize.getHeight();
    const marginX = 7, marginTop = 7, marginBottom = 12;
    const scale = Math.min((pageWidth - marginX * 2) / canvas.width, (pageHeight - marginTop - marginBottom) / canvas.height);
    const width = canvas.width * scale, height = canvas.height * scale;
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", (pageWidth - width) / 2, marginTop + Math.max(0, (pageHeight - marginTop - marginBottom - height) / 2), width, height, undefined, "FAST");
    const blob = pdf.output("blob");
    if (!blob?.size) throw new Error("The note PDF was empty. Please try again.");
    return blob;
  } finally {
    root.unmount();
    stage.remove();
  }
}
