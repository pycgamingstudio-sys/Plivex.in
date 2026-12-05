export function canSharePdf(browser, file) {
  try {
    return typeof browser?.share === "function" && Boolean(browser.canShare?.({ files: [file] }));
  } catch {
    return false;
  }
}

export async function sharePreparedPdf(browser, { file, title, text }, { fromClick = false } = {}) {
  if (!canSharePdf(browser, file)) return "unavailable";
  if (browser.userActivation?.isActive === false || (!fromClick && !browser.userActivation?.isActive)) {
    return "needs-tap";
  }

  try {
    await browser.share({ files: [file], title, text });
    return "shared";
  } catch (error) {
    if (error?.name === "AbortError") return "cancelled";
    if (error?.name === "NotAllowedError" && !fromClick) return "needs-tap";
    return "unavailable";
  }
}

export function downloadPdfFile(blob, filename) {
  if (!blob?.size) throw new Error("The PDF was empty. Please try again.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.hidden = true;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
