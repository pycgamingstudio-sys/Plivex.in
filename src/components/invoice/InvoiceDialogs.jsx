import { useEffect, useRef } from "react";
import { AlertCircle, Check, Info, MessageCircle, RotateCcw, X } from "lucide-react";

export function SignatureModal({ onClose, onSave }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  useEffect(() => { const canvas = canvasRef.current; if (!canvas) return; const context = canvas.getContext("2d"); if (!context) return; context.lineWidth = 2.2; context.lineCap = "round"; context.strokeStyle = "#2e2857"; context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }, []);
  const point = (event) => { const canvas = canvasRef.current; if (!canvas) return; const rect = canvas.getBoundingClientRect(); return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height }; };
  const start = (event) => { const context = canvasRef.current?.getContext("2d"); const p = point(event); if (!context || !p) return; drawing.current = true; context.beginPath(); context.moveTo(p.x, p.y); };
  const move = (event) => { const context = canvasRef.current?.getContext("2d"); const p = point(event); if (!context || !p || !drawing.current) return; context.lineTo(p.x, p.y); context.stroke(); };
  const clear = () => { const canvas = canvasRef.current; const context = canvas?.getContext("2d"); if (canvas && context) { context.clearRect(0, 0, canvas.width, canvas.height); context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); } };
  return (
    <div className="app-chrome fixed inset-0 z-50 flex items-center justify-center bg-[#1f1c35]/45 p-4 backdrop-blur-sm"><div className="w-full max-w-[480px] rounded-2xl border bg-card p-5 text-card-foreground"><div className="flex items-start justify-between"><div><p className="font-mono-ui text-[10px] uppercase tracking-widest text-primary">Signature block</p><h3 className="mt-1 text-lg font-bold">Sign once, send with confidence.</h3><p className="mt-1 text-xs text-muted-foreground">Draw with your trackpad, mouse or finger.</p></div><button data-testid="button-close-signature" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button></div><div className="mt-5 overflow-hidden rounded-xl border border-dashed bg-white"><canvas data-testid="canvas-signature" ref={canvasRef} width={760} height={220} className="h-[140px] w-full touch-none" onPointerDown={start} onPointerMove={move} onPointerUp={() => { drawing.current = false; }} onPointerLeave={() => { drawing.current = false; }} /></div><div className="mt-4 flex items-center justify-between"><button data-testid="button-clear-signature" onClick={clear} className="flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-primary"><RotateCcw className="h-3.5 w-3.5" />Clear canvas</button><div className="flex gap-2"><button data-testid="button-cancel-signature" onClick={onClose} className="rounded-lg border px-3.5 py-2 text-xs font-semibold hover:bg-secondary">Cancel</button><button data-testid="button-save-signature" onClick={() => { if (canvasRef.current) onSave(canvasRef.current.toDataURL("image/png")); onClose(); }} className="flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground"><Check className="h-3.5 w-3.5" />Use signature</button></div></div></div></div>
  );
}

export function Toast({ toast, onClose }) {
  if (!toast) return null;
  return (
    <div className="app-chrome fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-1/2 z-[60] flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-full border bg-card px-3 py-2.5 text-[11px] font-semibold text-card-foreground shadow-[0_10px_32px_rgba(38,34,78,.16)] fade-up sm:bottom-5 sm:px-4 sm:text-xs"><span className={`flex h-5 w-5 items-center justify-center rounded-full ${toast.kind === "success" ? "bg-emerald-100 text-emerald-700" : toast.kind === "error" ? "bg-destructive/15 text-destructive" : "bg-secondary text-primary"}`}>{toast.kind === "success" ? <Check className="h-3 w-3" /> : toast.kind === "error" ? <AlertCircle className="h-3 w-3" /> : <Info className="h-3 w-3" />}</span>{toast.message}<button data-testid="button-close-toast" onClick={onClose} className="ml-1 rounded-full p-0.5 text-muted-foreground hover:bg-secondary"><X className="h-3 w-3" /></button></div>
  );
}

export function WhatsAppNumberModal({ value, onChange, onClose, onSend, sending = false }) {
  return (
    <div className="app-chrome fixed inset-0 z-50 flex items-center justify-center bg-[#1f1c35]/45 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-[410px] rounded-2xl border bg-card p-5 text-card-foreground shadow-[0_22px_90px_rgba(23,18,60,.25)]" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div><div className="flex items-center gap-2 text-[#25D366]"><MessageCircle className="h-4 w-4" /><p className="font-mono-ui text-[10px] font-medium uppercase tracking-[0.18em]">WhatsApp</p></div><h3 className="mt-2 text-[20px] font-bold tracking-[-0.04em]">Enter Client's WhatsApp Number</h3><p className="mt-1 text-[12px] text-muted-foreground">Include the country code for numbers outside your workspace country.</p></div>
          <button data-testid="button-close-whatsapp-modal" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary" aria-label="Close WhatsApp number dialog"><X className="h-4 w-4" /></button>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); onSend(); }} className="mt-5">
          <label className="block text-[12px] font-semibold text-muted-foreground">Client WhatsApp Number<input autoFocus data-testid="input-whatsapp-number" type="tel" value={value} onChange={(event) => onChange(event.target.value)} placeholder="Client phone number" className="mt-1.5 w-full rounded-lg border bg-card px-3 py-2.5 text-[13px] text-foreground placeholder:text-muted-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/10" /></label>
          <div className="mt-5 flex justify-end gap-2"><button type="button" data-testid="button-cancel-whatsapp" onClick={onClose} className="rounded-lg border px-3.5 py-2.5 text-[12px] font-semibold text-muted-foreground hover:bg-secondary">Cancel</button><button type="submit" disabled={sending} data-testid="button-send-whatsapp" className="flex items-center gap-2 rounded-lg bg-[#25D366] px-3.5 py-2.5 text-[12px] font-bold text-white hover:-translate-y-0.5 disabled:opacity-70"><MessageCircle className="h-3.5 w-3.5" />{sending ? "Sending…" : "Send"}</button></div>
        </form>
      </div>
    </div>
  );
}

