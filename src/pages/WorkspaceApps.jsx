import { TierMark } from "@/components/ui/Experience"
import { usePlanBranding } from "@/lib/PlanBrandingContext"
import { useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Search } from "lucide-react"
import { useAuth } from "@/lib/AuthContext"
import { supabase } from "@/api/backendClient"
import { appGroups, findModules } from "@/lib/moduleRegistry"
import { useModuleDirectory } from "@/lib/useModuleDirectory"
import { useWorkspaceFeatures } from "@/lib/workspaceFeatures"
import { EmptyState, ErrorState, ModuleCard, Skeleton } from "@/components/ui/workspace"

export default function WorkspaceApps() {
  const { plan } = usePlanBranding()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const term = params.get("q") || ""
  const navigate = useNavigate()
  const [owner, setOwner] = useState(null)
  const { features, ready: loaded, error } = useWorkspaceFeatures(user?.workspace_id)
  const { items, ready, openPaywall, verificationFailed, refreshAccessStatus } = useModuleDirectory(loaded ? features : null,
    Boolean(user?.id && owner === user.id))
  useEffect(() => {
    let live = true
    if (!user?.id) return
    supabase.functions.invoke("owner-controls", { body: { action: "overview" } })
      .then(({ data, error }) => {
        if (live) setOwner(!error && data?.authorized === true ? user.id : null)
      }).catch(() => { if (live) setOwner(null) })
    return () => { live = false }
  }, [user?.id, user?.workspace_id])

  if (error) return <ErrorState message={error} onRetry={() => navigate(0)} />
  if (!ready) return <div aria-busy="true" aria-label="Loading apps">
    <Skeleton className="mb-3 h-12" /><Skeleton className="h-40" />
  </div>

  if (verificationFailed) return <ErrorState
    message="We couldn’t verify your workspace plan. Retry to load your apps."
    onRetry={() => void refreshAccessStatus()}
  />

  const matches = findModules(term, items)
  return <div className="min-w-0 space-y-7">
    <div className="flex items-center justify-between"><h1 className="font-heading text-xl font-bold">All Apps</h1><TierMark plan={plan} label><img alt="" src="/plivex-loading-logo.png" className="size-7"/></TierMark></div>
    <label className="flex min-h-12 items-center gap-3 rounded-xl border bg-card px-4 text-card-foreground focus-within:ring-2 focus-within:ring-ring">
      <Search size={19} aria-hidden="true" />
      <input type="search" aria-label="Search apps" placeholder="Search apps or tasks" maxLength={100}
        className="min-w-0 flex-1 bg-transparent py-3 text-base" value={term}
        onChange={event => setParams(event.target.value ? { q: event.target.value } : {}, { replace: true })} />
      {term && <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" onClick={() => setParams({}, { replace: true })}>Clear</button>}
    </label>
    <span className={term ? "block text-sm text-muted-foreground" : "sr-only"} role="status">{matches.length} {matches.length === 1 ? "app" : "apps"}</span>
    {!matches.length && <EmptyState title="No matching apps" description="Try a different name or clear the search."
      action={<button type="button" className="min-h-11 text-primary" onClick={() => setParams({}, { replace: true })}>Clear search</button>} />}
    {appGroups.map(group => {
      const entries = matches.filter(item => item.group === group.id)
      if (!entries.length) return null
      return <section key={group.id} aria-labelledby={"apps-" + group.id}>
        <h2 id={"apps-" + group.id} className="mb-3 font-heading text-lg font-bold">{group.label}</h2>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {entries.map(item => {
            const props = { title: item.label, group: item.group, icon: item.icon }
            if (item.locked) return <ModuleCard key={item.id} {...props} lockLabel={item.lockLabel} onUnlock={() => openPaywall(item.id)} />
            if (!item.enabled) return <div key={item.id} data-module-group={item.group} className="ui-panel">
              <strong>{item.label}</strong><p className="ui-caption">Enable in the workspace feature library</p>
            </div>
            return <ModuleCard key={item.id} {...props} to={item.route} state={item.state}
              onAction={item.id === "billing" ? () => openPaywall() : undefined} />
          })}
        </div>
      </section>
    })}
  </div>
}
