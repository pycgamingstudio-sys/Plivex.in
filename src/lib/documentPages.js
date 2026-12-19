// All measurements use the unscaled print layout. Keep normal rows, totals and payment codes intact.
export function pageRanges(height, capacity, blocks) {
  const pages = [];
  for (let top = 0; top < height;) {
    let end = Math.min(height, top + capacity);
    for (const block of blocks) {
      if (block.top > top && block.top < end && block.bottom > end && block.bottom - block.top <= capacity)
        end = block.top;
    }
    pages.push({ top, height: end - top });
    top = end;
  }
  return pages;
}

export async function renderDocumentPages(pdf, source, capture) {
  const width = source.offsetWidth;
  const height = source.scrollHeight;
  if (!width || !height) throw new Error("The document is still loading.");
  const printWidth = pdf.internal.pageSize.getWidth() - 12;
  const printHeight = pdf.internal.pageSize.getHeight() - 18;
  const maxHeight = Math.floor(width * printHeight / printWidth);
  const base = source.getBoundingClientRect();
  const ratio = height / base.height;
  const blocks = [...source.querySelectorAll("[data-pdf-keep-together], p, img")].map(node => {
    const rect = node.getBoundingClientRect();
    return { top: Math.floor((rect.top - base.top) * ratio), bottom: Math.ceil((rect.bottom - base.top) * ratio) };
  }).sort((a,b) => b.top - a.top);
  // Allow a small adjustment for a near-full page, never shrink a long document to one sheet.
  const capacity = height <= maxHeight * 1.06 ? height : maxHeight;
  const mm = Math.min(printWidth / width, printHeight / capacity);
  for (const page of pageRanges(height, capacity, blocks)) {
    const canvas = await capture(source, {
      width, height: page.height, y: page.top, scale: 3, useCORS: true, logging: false,
      backgroundColor: "#ffffff", windowWidth: width, imageTimeout: 5000,
      onclone: (_, copy) => {
        const wrap = copy.closest(".preview-scale-inner");
        if (wrap) {
          wrap.style.transform = "none";
          wrap.parentElement.style.overflow = "visible";
        }
      },
    });
    if (page.top) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", (pdf.internal.pageSize.getWidth() - width * mm) / 2,
      6, width * mm, page.height * mm, undefined, "FAST");
    canvas.width = canvas.height = 0;
  }
}
