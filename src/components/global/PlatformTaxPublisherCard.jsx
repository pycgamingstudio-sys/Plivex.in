import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { supabase } from "@/api/backendClient";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

export default function PlatformTaxPublisherCard() {
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState(null);
  const { confirm } = useBrandedDialog();

  const checkAccess = useCallback(async () => {
    setChecking(true);
    try {
      const { data, error } = await supabase.functions.invoke("platform-tax-publisher", { body: { action: "check_access" } });
      setAuthorized(!error && data?.authorized === true);
    } catch {
      setAuthorized(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { checkAccess(); }, [checkAccess]);

  const publish = async () => {
    const accepted = await confirm(
      "Publish all currently eligible draft tax rules across Plivex's supported countries? The server will validate each rule. Rules that fail validation will remain drafts.",
      { title: "Publish eligible tax rules?", confirmLabel: "Publish rules" }
    );
    if (!accepted) return;
    setPublishing(true);
    setResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("platform-tax-publisher", {
        body: { action: "publish_all_drafts", confirm: true },
      });
      if (error) {
        let message = error.message || "Tax publication request failed.";
        try {
          const details = await error.context?.clone?.().json();
          if (details?.error) message = details.error;
        } catch { /* retain SDK error */ }
        throw new Error(message);
      }
      setResult(data);
    } catch (error) {
      setResult({ ok: false, error: error.message || "Tax publication request failed." });
    } finally {
      setPublishing(false);
    }
  };

  if (checking || !authorized) return null;

  return (
    <section data-testid="platform-tax-publisher" className="mt-4 rounded-2xl border border-blue-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><ShieldCheck className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-foreground">Platform tax publication</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Restricted platform control. Eligible rules are validated individually before publication; rejected rules remain drafts.</p>
          <button type="button" onClick={publish} disabled={publishing} className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60">
            {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {publishing ? "Publishing tax rules…" : "Publish eligible tax rules"}
          </button>
          {result && (
            <div role={result.ok ? "status" : "alert"} className={`mt-3 rounded-lg p-3 text-xs ${result.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
              {result.error ? result.error : (
                <>
                  <p className="flex items-center gap-1.5 font-semibold"><CheckCircle2 className="h-4 w-4" />Publication request finished</p>
                  <p className="mt-1">Published: {result.published ?? 0} · Rejected: {result.rejected ?? 0} · Attempted: {result.attempted ?? 0}</p>
                  {result.rejected > 0 && <p className="mt-1">Some rules need correction before they can be published. They remain drafts.</p>}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
