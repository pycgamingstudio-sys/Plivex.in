import { availability, minimum, names } from "./billing/registry.mjs"
import { APP_EDITION } from "@/api/backendClient"
import { useAuth } from "@/lib/AuthContext"
import { useRole } from "@/lib/roles"
import { usePaywall } from "@/lib/paywall"
import { visibleModules, enabledForWorkspace } from "./moduleRegistry"

export function useModuleDirectory(features, controlsAuthorized = false) {
  const { user } = useAuth()
  const access = useRole()
  const { v2, canAccess, openPaywall, planLoading, plan, verified, refreshAccessStatus } = usePaywall()
  const hasGstrAccess = APP_EDITION === "global" || ["basic", "pro"].includes(String(plan || "").toLowerCase())
  const items = visibleModules({ ...access, controlsAuthorized, country: user?.country_code })
    .map(item => v2 && Object.hasOwn(minimum,item.id) ? {
      ...item, enabled: enabledForWorkspace(item, features || [], user?.workspace_type),
      locked: !canAccess(item.id),
      lockLabel: availability(item.id,user?.country_code)==="Coming soon" ? "Coming soon" : "Available in "+names[minimum[item.id]],
    } : ({
      ...item,
      enabled: enabledForWorkspace(item, features || [], user?.workspace_type),
      locked: item.id === "taxSummary" ? !hasGstrAccess
        : Boolean(item.plan && !canAccess(item.plan)),
      lockLabel: item.id === "taxSummary" ? "Available in Plus or higher" : "Available in Pro",
    }))
  return { items, ready: Array.isArray(features) && !planLoading, openPaywall,
    verificationFailed: APP_EDITION !== "global" && verified === false && !planLoading,
    refreshAccessStatus }
}
