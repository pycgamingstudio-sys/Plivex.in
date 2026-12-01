import Logo from "@/components/Logo";

/** Minimal branded loader using the existing first-party Plivex logo. */
export default function PlivexLoadingScreen({ label = "Plivex is loading" }) {
  return (
    <main className="plivex-loading-screen" role="status" aria-live="polite" aria-label={label}>
      <section className="plivex-loading-brand">
        <span className="plivex-loading-logo"><Logo className="h-[64px] w-[64px]" rounded="rounded-xl" /></span>
        <p className="plivex-loading-caption">{label}…</p>
      </section>
    </main>
  );
}
