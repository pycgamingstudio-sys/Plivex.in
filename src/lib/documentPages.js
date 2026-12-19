// Capture the complete document once. Use the actual rendered dimensions so
// mobile preview scaling cannot crop the footer, signature or payment code.
export async function renderDocumentPages(pdf, source, capture) {
  const width = source.offsetWidth;
  const height = source.scrollHeight;
  if (!width || !height) throw new Error("The document is still loading.");
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  // Keep normal A4 captures at 3x, limiting canvas memory on very dense orders.
  const scale = Math.min(3, Math.sqrt(12000000 / (width * height)), 15000 / height);
  const canvas = await capture(source, {
    scale, useCORS: true, logging: false, backgroundColor: "#ffffff",
    windowWidth: width, imageTimeout: 5000,
    onclone: (_, copy) => {
      const wrap = copy.closest(".preview-scale-inner");
      if (wrap) {
        wrap.style.transform = "none";
        wrap.parentElement.style.overflow = "visible";
      }
    },
  });
  try {
    if (!canvas.width || !canvas.height) throw new Error("Could not render the document.");
    const mm = Math.min((pageWidth - 8) / canvas.width, (pageHeight - 15) / canvas.height);
    const imageWidth = canvas.width * mm;
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", (pageWidth - imageWidth) / 2,
      4, imageWidth, canvas.height * mm, undefined, "FAST");
  } finally {
    canvas.width = canvas.height = 0;
  }
}
