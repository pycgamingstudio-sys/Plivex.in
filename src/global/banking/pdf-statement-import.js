import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { parseBankPdfTable } from "./pdf-statement-table.js";

export async function parseBankPdfStatement(file,{dateFormat,signal}={}) {
  const data = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  if (new TextDecoder().decode(data.subarray(0,5))!=="%PDF-") throw new Error("Choose a valid PDF statement.");
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({data,isEvalSupported:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false});
  const abort = () => { task.destroy().catch(()=>{}); };
  signal?.addEventListener("abort",abort,{once:true});
  try {
    const doc = await task.promise;
    if (doc.numPages>20) throw new Error("Use a PDF with up to 20 pages, or download the CSV from your bank.");
    const pages = [];
    for (let index=1;index<=doc.numPages;index+=1) {
      signal?.throwIfAborted();
      const page = await doc.getPage(index);
      const content = await page.getTextContent();
      if (content.items.length>12000) throw new Error("The PDF page is too complex to parse safely. Use the CSV export.");
      pages.push(content.items);
    }
    return parseBankPdfTable(pages,{dateFormat});
  } catch (error) {
    if (error?.name==="PasswordException") throw new Error("Use the bank's CSV export for a password-protected statement.");
    throw error;
  } finally {
    signal?.removeEventListener("abort",abort);
    if (!signal?.aborted) await task.destroy();
  }
}
