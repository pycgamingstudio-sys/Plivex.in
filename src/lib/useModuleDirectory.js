import { useAuth } from "@/lib/AuthContext"
import { useRole } from "@/lib/roles"
import { usePaywall } from "@/lib/paywall"
import { visibleModules, enabledForWorkspace } from "./moduleRegistry"

export function useModuleDirectory(features, controlsAuthorized = false) {
  const { user } = useAuth()
  const access = useRole()
  const { canAccess, openPaywall, planLoading, plan } = usePaywall()
  const items = visibleModules({ ...access, controlsAuthorized, country: user?.country_code })
    .map(item => ({
      ...item,
      enabled: enabledForWorkspace(item, features || [], user?.workspace_type),
      locked: item.id === "taxSummary" ? !["basic", "pro", "enterprise"].includes(String(plan).toLowerCase())
        : Boolean(item.plan && !canAccess(item.plan)),
      lockLabel: item.id === "taxSummary" ? "Available in Basic or Pro" : "Available in Pro",
    }))
  return { items, ready: Array.isArray(features) && !planLoading, openPaywall }
}
