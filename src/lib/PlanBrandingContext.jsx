import { createContext, useContext, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { getFeatureBranding, isWorkspaceBrandingPath } from "./planBranding";

const FREE_BRANDING = { plan: "free", getFeatureBranding: () => null, canAccess: () => false };
const PlanBrandingContext = createContext(FREE_BRANDING);

export function PlanBrandingProvider({ plan, featureCatalog, canAccess, children }) {
  const { pathname } = useLocation();
  const inWorkspace = isWorkspaceBrandingPath(pathname);
  const value = useMemo(() => inWorkspace ? {
    plan,
    getFeatureBranding: (feature) => getFeatureBranding(featureCatalog, feature),
    canAccess,
  } : FREE_BRANDING, [inWorkspace, plan, featureCatalog, canAccess]);
  return <PlanBrandingContext.Provider value={value}>{children}</PlanBrandingContext.Provider>;
}

export function usePlanBranding() {
  return useContext(PlanBrandingContext);
}
