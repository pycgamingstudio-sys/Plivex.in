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
