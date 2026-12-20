import { minimum, tiers } from "./billing/registry.mjs";
import { getPlanFeatureKey } from "./planBranding";
import { createContext, useContext, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { getFeatureBranding, isWorkspaceBrandingPath } from "./planBranding";

const FREE_BRANDING = { plan: "free", getFeatureBranding: () => null, canAccess: () => false };
const PlanBrandingContext = createContext(FREE_BRANDING);

export function PlanBrandingProvider({ v2, plan, featureCatalog, canAccess, children }) {
  const { pathname } = useLocation();
  const inWorkspace = isWorkspaceBrandingPath(pathname);
  const value = useMemo(() => inWorkspace ? {
    plan,
    getFeatureBranding: (feature) => {
      if (!v2) return getFeatureBranding(featureCatalog, feature);
      const rank = minimum[getPlanFeatureKey(feature)];
      return rank > 0 ? tiers[rank] : null;
    },
    canAccess,
  } : FREE_BRANDING, [inWorkspace, v2, plan, featureCatalog, canAccess]);
  return <PlanBrandingContext.Provider value={value}>{children}</PlanBrandingContext.Provider>;
}

export function usePlanBranding() {
  return useContext(PlanBrandingContext);
}
