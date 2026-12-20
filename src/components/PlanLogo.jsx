import { planArtwork } from "@/lib/planBranding";
import { TierMark } from "./ui/Experience";
import { useState } from "react";
import { usePlanBranding } from "@/lib/PlanBrandingContext";

const FALLBACK_LOGO = "/plivex-loading-logo.png";

function LogoImage({ sources, alt, className, plan }) {
  const [attempt, setAttempt] = useState(0);
  if (!sources[attempt]) {
    return <span className={`inline-grid place-items-center ${className}`} data-branding-plan={plan} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>P</span>;
  }
  return (
    <img src={sources[attempt]} alt={alt} width="96" height="96" decoding="async"
      className={`object-contain ${className}`} data-branding-plan={plan}
      onError={() => setAttempt((index) => index + 1)} />
  );
}

export default function PlanLogo({
  plan: requestedPlan = undefined, variant = "transparent", compact = false, className = "", alt = undefined,
  defaultSrc = "/favicon.ico", loading = false,
}) {
  const { plan: workspacePlan } = usePlanBranding();
  const plan = requestedPlan ?? workspacePlan;
  const label = alt ?? (plan && plan !== "free" ? `Plivex ${plan[0].toUpperCase() + plan.slice(1)}` : "Plivex");
  if (requestedPlan == null) return <TierMark plan={plan} loading={loading}><LogoImage plan={plan} alt={label} className={className} sources={[defaultSrc, FALLBACK_LOGO]} /></TierMark>;
  const size = compact && variant === "transparent" ? 64 : 192;
  const primarySrc = planArtwork(plan, variant, size, defaultSrc);
  const alternateSrc = planArtwork(plan, "transparent", size === 64 ? 192 : 64, defaultSrc);
  const sources = [...new Set([primarySrc, alternateSrc, defaultSrc, FALLBACK_LOGO])];
  return <LogoImage key={sources.join("|")} sources={sources} alt={label} className={`shrink-0 ${className}`} plan={plan} />;
}
