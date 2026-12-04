import Logo from "@/components/Logo";

/**
 * Compact, text-free Plivex loader for in-app loading states.
 * Use centered for full-screen route/workspace transitions.
 */
export default function PlivexLogoLoader({ size = 34, centered = false, className = "" }) {
  const mark = (
    <span
      className="plivex-logo-loader-mark"
      style={{ "--plivex-loader-size": `${size}px` }}
      aria-hidden="true"
    >
      <Logo className="h-full w-full" rounded="rounded-[9px]" />
    </span>
  );

  if (centered) {
    return (
      <div className={`plivex-logo-loader-screen ${className}`} role="status" aria-label="Loading Plivex" aria-live="polite">
        {mark}
      </div>
    );
  }

  return (
    <span className={`plivex-logo-loader ${className}`} role="status" aria-label="Loading Plivex" aria-live="polite">
      {mark}
    </span>
  );
}
