import { usePlanBranding } from "@/lib/PlanBrandingContext";
import PlanLogo from "@/components/PlanLogo";

export function PlanShiningMark({ className = "", style }) {
  const { plan } = usePlanBranding();
  return (
    <span className={className} style={style} data-loader-plan={plan} aria-hidden="true">
      <PlanLogo loading alt="" defaultSrc="/plivex-loading-logo.png" className="h-full w-full" />
    </span>
  );
}

export default function PlanAwareLoader({ size = 44, centered = false, className = "" }) {
  const Container = centered ? "div" : "span";
  return (
    <Container className={`${centered ? "plivex-logo-loader-screen" : "plivex-logo-loader"} ${className}`}
      style={{ "--plivex-loader-size": `${centered && size === 44 ? 56 : size}px` }}
      role="status" aria-label="Loading Plivex" aria-live="polite">
      <PlanShiningMark className="plivex-logo-loader-mark" />
    </Container>
  );
}
