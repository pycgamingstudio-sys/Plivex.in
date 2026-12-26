import { WorkspaceFeedback, TierMark } from "../ui/Experience"
import { usePlanBranding } from "@/lib/PlanBrandingContext"
import { useTeamInbox, ChatLink, BellChats } from "./TeamInbox"
import PlanLogo from "@/components/PlanLogo"
import { tierOf } from "@/lib/identity.mjs"
import PlanStatusCard from "@/components/PlanStatusCard"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Bell, ChevronDown, Plus } from "lucide-react"
import Logo from "@/components/Logo"
import AccountProfileModal from "@/components/AccountProfileModal"
import LanguageSwitcher from "@/components/LanguageSwitcher"
import { Dialog, DialogTitle, DialogContent } from "@/components/ui/dialog"
import { useAuth } from "@/lib/AuthContext"
import { useRole } from "@/lib/roles"
import { usePaywall } from "@/lib/paywall"
import { getCountryByCode, getCountryFlag } from "@/global/countries/country-registry.js"
import { useModuleDirectory } from "@/lib/useModuleDirectory"
import { appGroups } from "@/lib/moduleRegistry"
import WorkspaceSearch from "./WorkspaceSearch"

const control = "flex h-11 w-11 shrink-0 items-center justify-center text-sm font-semibold transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
const row = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
const headings = { shortcuts: "Keyboard shortcuts", account: "Account", create: "Quick Create", workspace: "Workspace", notifications: "Notification centre" }

export function GroupLinks({ features, controlsAuthorized }) {
  const { items, ready, openPaywall } = useModuleDirectory(features, controlsAuthorized)
  if (!ready) return null
  return <nav aria-label="App groups" className="mt-4 border-t pt-3">
    {appGroups.filter(group => items.some(item => item.group === group.id)).map(group =>
      <details key={group.id}>
        <summary className={row + " cursor-pointer"}>
          <span data-module-group={group.id} className="rounded-lg bg-[var(--ui-tint)] p-1.5"><group.icon size={16} aria-hidden="true" /></span>
          {group.label}
        </summary>
        <div className="ml-4 border-l pl-1">
          {items.filter(item => item.group === group.id).map(item =>
            item.locked || item.id === "billing" ?
              <button key={item.id} className={row} type="button" onClick={() => openPaywall()}>{item.label}{item.locked && " · " + item.lockLabel}</button> :
              item.enabled ? <Link key={item.id} to={item.route} state={item.state} className={row}>{item.label}</Link> :
                <span key={item.id} className="block p-3 text-sm">{item.label} · Enable in feature library</span>)}
        </div>
      </details>)}
  </nav>
}

export default function WorkspaceHeader({ asHeading = false, title, features, controlsAuthorized, isDark, setIsDark, onCreate }) {
  const Title = asHeading ? "h1" : "div"
  const [panel, setPanel] = useState(null)
  const { user, logout } = useAuth()
  const inbox = useTeamInbox(user)
  const {plan} = usePlanBranding()
  const { openPaywall, planLoading } = usePaywall()
  const { canAccessRoute } = useRole()
  const { items, ready } = useModuleDirectory(features, controlsAuthorized)
  const navigate = useNavigate()
  const country = getCountryByCode(user?.country_code)?.name || user?.country_code
  const choices = [
    ["invoices", "Invoice", "sales", null],
    ["quotations", "Quotation", "sales", "new-quotation"],
    ["crm", "Client", "crm", "new-client"],
    ["leads", "Lead", "crm", "new-lead"],
    ["expenses", "Expense", "purchase", "new-expense"],
  ].filter(([id]) => items.some(item => item.id === id && item.enabled) &&
    (id === "invoices" || id === "quotations" ? canAccessRoute("/invoice-builder") : id !== "expenses" || user?.role !== "accountant"))
  function create([id, , tab, intent]) {
    setPanel(null)
    if (items.find(item => item.id === id)?.locked) return openPaywall()
    if (id === "invoices") return navigate("/invoice-builder", { state: { newInvoice: true } })
    if (onCreate) return onCreate(tab, intent)
    navigate("/dashboard", { state: { initialTab: tab, initialIntent: intent } })
  }
  const review = items.filter(item => ["approvals", "invoices", "tickets", "contracts", "nova"].includes(item.id) && item.enabled)
  return <>
    <WorkspaceFeedback key={user?.workspace_id} workspace={user?.workspace_id} ready={!planLoading} onShortcut={command => {
      if (panel) return
      if (command === "help") return setPanel("shortcuts")
      const choice = choices.find(item => item[0] === "invoices")
      if (ready && choice) create(choice)
    }}/>
    <header className="sticky top-0 z-20 shrink-0 border-b bg-card text-card-foreground">
      <div className="flex min-w-0 items-center gap-2.5 px-3 py-2 sm:gap-3 sm:px-5">
        <button type="button" data-testid="mobile-workspace-identity" onClick={() => setPanel("workspace")}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-left" aria-label={"Current workspace " + (user?.workspace_name || "")}>
          <Logo className="h-7 w-7 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate font-heading text-sm font-bold">{user?.workspace_name || "Workspace"}</span>
            <span data-testid="active-workspace-edition" className="block truncate text-xs">{getCountryFlag(user?.country_code)} {country} · {user?.currency_code}</span>
          </span>
          <ChevronDown aria-hidden="true" size={15} className="hidden shrink-0 sm:block" />
        </button>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-3">
          {user?.workspace_id && <WorkspaceSearch key={user.workspace_id} workspaceId={user.workspace_id} features={features} controlsAuthorized={controlsAuthorized} />}
          {ready && choices.length > 0 && <button type="button" aria-label="Quick Create" title="Quick Create" className={control + " rounded-xl border border-primary/20 bg-primary text-primary-foreground shadow-[0_3px_10px_rgba(23,73,216,.2)] hover:bg-primary/90 active:scale-[.97]"} onClick={() => setPanel("create")}><Plus size={20} strokeWidth={2.4} /></button>}
          <ChatLink items={inbox} />
          <button type="button" aria-label="Notifications" title="Notifications" className={control + " ml-0.5 rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:border-primary/30 hover:bg-muted hover:text-foreground"} onClick={() => setPanel("notifications")}><Bell size={19} strokeWidth={1.9} /></button>
          <button type="button" aria-label="Account" title="Account profile" className={control + " rounded-full border-2 border-white bg-[var(--ui-nova)] font-heading text-primary shadow-[0_0_0_1px_rgba(23,73,216,.18),0_2px_7px_rgba(15,23,42,.1)]"} onClick={() => setPanel("account")}>
            <TierMark plan={plan}><span className="grid size-10 place-items-center">{(user?.full_name || user?.email || "U").slice(0, 1).toUpperCase()}</span></TierMark>
          </button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 px-4 pb-2 sm:px-5">
        <Title className="min-w-0 break-words font-heading text-lg font-bold">{title}</Title>
        <button type="button" aria-label="Manage plan" className="inline-flex min-h-11 shrink-0 items-center" onClick={()=>openPaywall()}>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:border-blue-300">
            <PlanLogo plan={plan} alt="" compact className="h-5 w-5"/>{tierOf(plan).title}
            <ChevronDown className="h-3.5 w-3.5 text-slate-500" aria-hidden/>
          </span>
        </button>
      </div>
    </header>
    <Dialog open={Boolean(headings[panel])} onOpenChange={open => { if (!open) setPanel(null) }}>
      <DialogContent aria-describedby={undefined} className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl">
        <DialogTitle>{headings[panel]}</DialogTitle>
        {panel === "workspace" && <div>
          <p className="break-words font-bold">{user?.workspace_name || "Workspace"}</p>
          <p>{country} · {user?.currency_code}</p>
          {canAccessRoute("/workspace/financial-intelligence/entities") && <Link className={row} to="/workspace/financial-intelligence/entities" onClick={() => setPanel(null)}>Entity consolidation</Link>}
          {canAccessRoute("/settings") && <Link className={row} to="/settings" onClick={() => setPanel(null)}>Workspace settings</Link>}
        </div>}
        {panel === "create" && <div>{choices.map(choice => <button key={choice[0]} type="button" className={row} onClick={() => create(choice)}>{choice[1]}</button>)}</div>}
        {panel === "notifications" && <div>
          <BellChats items={inbox} close={()=>setPanel(null)}/>
          <p className="mb-2 text-sm">Review activity in your apps</p>
          {review.map(item => <Link key={item.id} className={row} to={item.route} onClick={() => setPanel(null)}>{item.label}</Link>)}
          {!review.length && <Link className={row} to="/workspace/tasks" onClick={() => setPanel(null)}>My tasks</Link>}
        </div>}
        {panel === "shortcuts" && <div className="space-y-3"><p>Ctrl + K · Search workspace</p><p>N · New invoice</p><p>? · Shortcuts</p><p>Esc · Close</p></div>}
        {panel === "account" && <div>
          <button className={row} type="button" onClick={() => setPanel("shortcuts")}>Keyboard shortcuts</button>
          <button type="button" className={row} onClick={() => setPanel("profile")}>My profile</button>
          <button type="button" className={row} onClick={() => setIsDark(value => !value)}>{isDark ? "Light mode" : "Dark mode"}</button>
          <button type="button" className={row} onClick={() => { setPanel(null); openPaywall() }}>Plan & billing</button>
          <details><summary className={row + " cursor-pointer"}>Subscription status</summary><PlanStatusCard /></details>
          <LanguageSwitcher className="mx-3 my-2" />
          <Link className={row} to="/help-center" onClick={() => setPanel(null)}>Help center</Link>
          <button type="button" className={row} onClick={() => logout(true)}>Log out</button>
        </div>}
      </DialogContent>
    </Dialog>
    {panel === "profile" && <AccountProfileModal onClose={() => setPanel(null)} />}
  </>
}
