import { useEffect, useState } from "react";
import Logo from "@/components/Logo";

/**
 * Branded loading state shared by auth, route chunks and the workspace gate.
 * The short brand moment naturally gives way to a useful dashboard skeleton
 * if the underlying request is still pending.
 */
export default function PlivexLoadingScreen({ variant = "splash", label = "Preparing your Plivex workspace" }) {
  const [showSkeleton, setShowSkeleton] = useState(variant === "skeleton");

  useEffect(() => {
    if (variant === "skeleton") {
      setShowSkeleton(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setShowSkeleton(true), 680);
    return () => window.clearTimeout(timer);
  }, [variant]);

  return (
    <main className="plivex-loading-screen" role="status" aria-live="polite" aria-label={label}>
      {!showSkeleton ? (
        <section className="plivex-loading-brand" aria-label="Plivex is starting">
          <span className="plivex-loading-logo"><Logo className="h-14 w-14" /></span>
          <strong className="plivex-loading-wordmark">Pli<span>vex</span></strong>
          <span className="plivex-loading-caption">{label}…</span>
          <span className="plivex-loading-progress" aria-hidden="true"><span /></span>
        </section>
      ) : (
        <section className="plivex-loading-skeleton" aria-label="Loading workspace content">
          <header className="plivex-skeleton-topbar">
            <span className="plivex-skeleton-block plivex-skeleton-brand" />
            <span className="plivex-skeleton-block plivex-skeleton-avatar" />
          </header>
          <div className="plivex-skeleton-layout">
            <aside className="plivex-skeleton-sidebar">
              {Array.from({ length: 6 }, (_, index) => <span key={index} className="plivex-skeleton-block plivex-skeleton-nav" />)}
            </aside>
            <div className="plivex-skeleton-content">
              <div className="plivex-skeleton-heading">
                <span className="plivex-skeleton-block plivex-skeleton-title" />
                <span className="plivex-skeleton-block plivex-skeleton-action" />
              </div>
              <div className="plivex-skeleton-cards">
                {Array.from({ length: 4 }, (_, index) => <span key={index} className="plivex-skeleton-block plivex-skeleton-card" />)}
              </div>
              <span className="plivex-skeleton-block plivex-skeleton-panel" />
              <span className="plivex-skeleton-block plivex-skeleton-panel plivex-skeleton-panel-short" />
            </div>
          </div>
          <span className="sr-only">{label}…</span>
        </section>
      )}
    </main>
  );
}
