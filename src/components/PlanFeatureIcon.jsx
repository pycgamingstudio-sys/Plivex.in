import { Lock } from "lucide-react";
import { usePlanBranding } from "@/lib/PlanBrandingContext";
import PlanLogo from "@/components/PlanLogo";

// Place this inside a positioned feature control or card. It only describes
// the existing entitlement and lets the control keep its existing action.
export default function PlanFeatureIcon({ feature, className = "", locked: lockedOverride }) {
  const branding = usePlanBranding();
  const plan = branding.getFeatureBranding(feature);
  if (!plan) return null;
  const locked = lockedOverride ?? !branding.canAccess(feature);
  const planName = plan[0].toUpperCase() + plan.slice(1);
  const label = locked ? `${planName} plan required` : `Included in ${planName}`;
  return (
    <span className={`pointer-events-none absolute end-1 top-1 z-[1] inline-flex items-center gap-0.5 text-current ${className}`}
      data-feature-plan={plan} data-feature-locked={locked}>
      <PlanLogo plan={plan} compact alt="" className="h-5 w-5" />
      {locked && <Lock aria-hidden="true" className="h-3 w-3" />}
      <span className="sr-only">{label}</span>
    </span>
  );
}
