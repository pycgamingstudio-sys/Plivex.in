import { supabase } from "@/api/backendClient";
import { downloadPdfFile } from "@/lib/pdfFileActions";

// Issuing the document already paid for its first export. Charge only
// subsequent exports, once per browser action even on a transport retry.
export async function downloadInvoicePdf(blob, filename, repeatId, refresh) {
  if (!blob?.size || await blob.slice(0, 5).text() !== "%PDF-") {
    throw new Error("PDF generation failed. Please try again.");
  }
  if (repeatId) {
    const params = { p_invoice_id: repeatId, p_request_id: crypto.randomUUID() };
    const record = () => supabase.rpc("record_invoice_pdf_download", params);
    let result = await record();
    if (result.status === 0) result = await record();
    if (result.error || result.data !== true) {
      throw new Error(/LIMIT|QUOTA|CAPACITY/i.test(result.error?.message || "")
        ? "Document limit reached. Review your plan before downloading again."
        : "Could not verify download usage. Please try again.");
    }
  }
  downloadPdfFile(blob, filename);
  if (repeatId && refresh) void Promise.resolve().then(() => refresh()).catch(() => {});
}
