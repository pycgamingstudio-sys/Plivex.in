import { useEffect, useState } from "react";
import Logo from "@/components/Logo";

/**
 * Branded Plivex loader. The skeleton deliberately mirrors the existing
 * Main Workspace dashboard shell; it does not replace or modify that UI.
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
          <span className="plivex-loading-logo"><Logo className="h-[58px] w-[58px]" rounded="rounded-xl" /></span>
          <strong className="plivex-loading-wordmark">Pli<span>vex</span></strong>
          <span className="plivex-loading-caption">{label}…</span>
          <span className="plivex-loading-progress" aria-hidden="true"><span /></span>
        </section>
      ) : (
        <section className="plivex-loading-skeleton" aria-label="Loading your Plivex workspace">
          <aside className="plivex-skeleton-sidebar" aria-hidden="true">
            <div className="plivex-skeleton-brand-row">
              <span className="plivex-skeleton-block plivex-skeleton-logo" />
              <span className="plivex-skeleton-brand-copy"><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></span>
            </div>
            <div className="plivex-skeleton-side-nav">
              {Array.from({ length: 8 }, (_, index) => <span key={index} className={`plivex-skeleton-nav-row ${index === 0 ? "is-active" : ""}`}><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></span>)}
            </div>
            <div className="plivex-skeleton-sidebar-bottom">
              <span className="plivex-skeleton-block plivex-skeleton-profile" />
              <span className="plivex-skeleton-block plivex-skeleton-invoice" />
            </div>
          </aside>
          <div className="plivex-skeleton-app">
            <header className="plivex-skeleton-topbar" aria-hidden="true">
              <div className="plivex-skeleton-current-page"><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></div>
              <div className="plivex-skeleton-top-actions"><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></div>
            </header>
            <main className="plivex-skeleton-content" aria-hidden="true">
              <div className="plivex-skeleton-welcome">
                <div><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></div>
                <i className="plivex-skeleton-block" />
              </div>
              <div className="plivex-skeleton-metrics">
                {Array.from({ length: 4 }, (_, index) => <div key={index} className="plivex-skeleton-metric"><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></div>)}
              </div>
              <div className="plivex-skeleton-panels">
                <section className="plivex-skeleton-chart"><div><i className="plivex-skeleton-block" /><i className="plivex-skeleton-block" /></div><i className="plivex-skeleton-block" /></section>
                <section className="plivex-skeleton-activity"><i className="plivex-skeleton-block" />{Array.from({ length: 4 }, (_, index) => <i key={index} className="plivex-skeleton-block" />)}</section>
              </div>
            </main>
            <nav className="plivex-skeleton-mobile-nav" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <i key={index} className="plivex-skeleton-block" />)}</nav>
          </div>
        </section>
      )}
    </main>
  );
}
