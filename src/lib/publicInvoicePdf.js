export async function downloadPublicInvoicePdf(article, filename = "Plivex-invoice.pdf") {
  if (!article) throw new Error("Invoice is not available.");
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
  const canvas = await html2canvas(article, { scale: 1.5, useCORS: true, backgroundColor: "#fff", logging: false });
  if (!canvas.width || !canvas.height) throw new Error("Could not render invoice.");
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const width = 190;
  const maxHeight = Math.floor(canvas.width * 277 / width);
  const sheet = document.createElement("canvas");
  sheet.width = canvas.width;
  for (let offset = 0; offset < canvas.height; offset += maxHeight) {
    sheet.height = Math.min(maxHeight, canvas.height - offset);
    sheet.getContext("2d").drawImage(canvas, 0, offset, canvas.width, sheet.height, 0, 0, canvas.width, sheet.height);
    if (offset) pdf.addPage();
    pdf.addImage(sheet, "PNG", 10, 10, width, sheet.height * width / canvas.width);
  }
  pdf.save(filename);
}
