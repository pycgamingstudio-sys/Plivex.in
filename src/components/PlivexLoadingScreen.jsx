import { useEffect, useState } from "react";
import { usePlanBranding } from "@/lib/PlanBrandingContext";
import { PlanShiningMark } from "@/components/PlanAwareLoader";

/** Minimal branded loader using the existing first-party Plivex logo. */
export default function PlivexLoadingScreen({ label = "Plivex is loading" }) {
  return (
    <main className="plivex-loading-screen" role="status" aria-live="polite" aria-label={label}>
      <section className="plivex-loading-brand">
        <PlanShiningMark className="plivex-loading-logo" />
        <p className="plivex-loading-caption">{label}…</p>
      </section>
    </main>
  );
}

// Keep the dashboard mounting while its first server-verified logo resolves.
// Never delay slow connections indefinitely or read a plan from browser storage.
export function WorkspaceEntryMark({ pending }) {
  const { plan } = usePlanBranding();
  const [done, setDone] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setDone(true), 1250);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (pending) return;
    if (plan === "free" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setDone(true);
      return;
    }
    const timer = window.setTimeout(() => setDone(true), 480);
    return () => window.clearTimeout(timer);
  }, [pending, plan]);
  if (done || (!pending && plan === "free")) return null;
  return <PlivexLoadingScreen />;
}
