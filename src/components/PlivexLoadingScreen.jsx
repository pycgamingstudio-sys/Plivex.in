

/** Minimal branded loader using the existing first-party Plivex logo. */
export default function PlivexLoadingScreen({ label = "Plivex is loading" }) {
  return (
    <main className="plivex-loading-screen" role="status" aria-live="polite" aria-label={label}>
      <section className="plivex-loading-brand">
        <span className="plivex-loading-logo"><img src="/plivex-loading-logo.png" alt="" className="h-full w-full object-contain" /></span>
        <p className="plivex-loading-caption">{label}…</p>
      </section>
    </main>
  );
}
