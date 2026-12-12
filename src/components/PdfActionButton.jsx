import { Download, LoaderCircle, Share2 } from "lucide-react";

export default function PdfActionButton({ action, busy = false, children, className = "", ...props }) {
  const download = action === "download";
  const Icon = busy ? LoaderCircle : download ? Download : Share2;
  const busyLabel = download ? "Downloading…" : "Sharing…";
  return (
    <button
      type="button"
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy || undefined}
      aria-label={busy ? busyLabel : props["aria-label"]}
      className={`inline-flex items-center gap-1.5 transition-transform motion-safe:active:scale-95 disabled:opacity-65 ${className}`}
    >
      <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${busy ? "motion-safe:animate-spin" : ""}`} />
      {busy ? <span role="status" className="whitespace-nowrap text-[11px]">{busyLabel}</span> : children}
    </button>
  );
}
