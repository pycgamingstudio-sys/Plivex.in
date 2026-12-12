import { useRef, useState } from "react";
import { downloadPdfFile, sharePreparedPdf } from "./pdfFileActions";

export default function usePdfShare() {
  const [busyKey, setBusyKey] = useState(null);
  const [pending, setPending] = useState(null);
  const working = useRef(false);

  async function start(key, prepare) {
    if (working.current) return;
    working.current = true;
    setBusyKey(key);
    try {
      const document = await prepare();
      const result = await sharePreparedPdf(navigator, document);
      if (result === "needs-tap" || result === "unavailable") {
        setPending({ ...document, canRetry: result === "needs-tap", downloaded: false });
      }
      return result;
    } finally {
      working.current = false;
      setBusyKey(null);
    }
  }

  async function confirm() {
    if (!pending?.canRetry || working.current) return;
    working.current = true;
    setBusyKey("confirm");
    try {
      // The file is already in memory. Call Web Share within this tap.
      const result = await sharePreparedPdf(navigator, pending, { fromClick: true });
      if (result === "shared") setPending(null);
      if (result !== "shared" && result !== "cancelled") {
        setPending((current) => current === pending ? { ...current, canRetry: false } : current);
      }
    } finally {
      working.current = false;
      setBusyKey(null);
    }
  }

  function download() {
    if (!pending || working.current) return;
    downloadPdfFile(pending.file, pending.file.name);
    setPending({ ...pending, downloaded: true });
  }

  return { busyKey, pending, start, confirm, download, close: () => setPending(null) };
}
