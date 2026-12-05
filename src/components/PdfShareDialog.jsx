import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import PdfActionButton from "@/components/PdfActionButton";

const button = "min-h-11 justify-center rounded-lg border px-3 py-2 text-sm font-semibold";

export default function PdfShareDialog({ sharing }) {
  const { pending, busyKey, confirm, download, close } = sharing;
  if (!pending) return null;
  const confirming = busyKey === "confirm";
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !confirming) close(); }}>
      <DialogContent className="w-[calc(100%-2rem)] rounded-xl">
        <DialogTitle>{pending.title} PDF is ready</DialogTitle>
        <DialogDescription>
          {pending.canRetry ? "Tap Share PDF to open your device’s share sheet." : "Download the PDF and attach it in your messaging or email app."}
        </DialogDescription>
        <div className="flex flex-wrap gap-2">
          {pending.canRetry && <PdfActionButton action="share" className={`${button} bg-primary text-primary-foreground`} busy={confirming} onClick={confirm}>Share PDF</PdfActionButton>}
          <PdfActionButton action="download" className={button} disabled={confirming} onClick={download}>Download PDF</PdfActionButton>
          {pending.downloaded && pending.whatsAppText && (
            <a href={`https://wa.me/?text=${encodeURIComponent(pending.whatsAppText + " Please see the attached PDF.")}`}
              className={`${button} inline-flex items-center`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
          )}
        </div>
        {pending.downloaded && <p role="status" className="text-sm text-muted-foreground">Download started. Open your messaging app and attach the PDF.</p>}
      </DialogContent>
    </Dialog>
  );
}
