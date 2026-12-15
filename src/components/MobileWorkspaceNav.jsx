import { Link, useLocation } from "react-router-dom"
import { House, ReceiptText, Users, Landmark, LayoutGrid } from "lucide-react"
import { canAccessTab } from "@/lib/roles"
import { byModule } from "@/lib/moduleRegistry"

export const primaryLinks = [
  { id: "home", to: "/workspace/dashboard", label: "Home", Icon: House },
  { id: "sales", to: byModule.invoices.route, label: "Sales", Icon: ReceiptText, tab: "sales" },
  { id: "customers", to: byModule.crm.route, label: "Customers", Icon: Users, tab: "crm" },
  { id: "money", to: byModule.books.route, label: "Money", Icon: Landmark, tab: "books" },
  { id: "apps", to: "/workspace/apps", label: "Apps", Icon: LayoutGrid },
]

export default function MobileWorkspaceNav({ role, section, desktop = false }) {
  const { pathname } = useLocation()
  const legacyDestinations = [
    ["/", "home"], ["/dashboard", "home"], ["/invoice-builder", "sales"],
    ["/invoice-history", "sales"], ["/invoice-shares", "sales"],
    ["/client-database", "customers"], ["/crm", "customers"],
    ["/workspace/pipelines", "customers"], ["/workspace/support", "customers"],
    ["/workspace/campaigns", "customers"], ["/workspace/contracts", "customers"],
    ["/workspace/hr", "customers"], ["/workspace/tasks", "customers"],
    ["/payment-logs", "money"], ["/platform/finance/bank-accounting", "money"],
    ["/workspace/financial-intelligence", "money"], ["/tax-summary", "money"],
    ["/inventory-procurement", "apps"], ["/platform/integrations/whatsapp-cloud", "apps"],
    ["/controls", "apps"], ["/nova", "apps"],
  ]
  const routeActive = primaryLinks.find(item => pathname === item.to ||
    (item.to !== "/" && pathname.startsWith(item.to + "/")))?.id
  const legacyActive = legacyDestinations.find(([route]) =>
    pathname === route || pathname.startsWith(route + "/"))?.[1]
  const active = routeActive || legacyActive || (section === "more" ? "apps" : section || "apps")
  const items = primaryLinks.filter(item => !item.tab || canAccessTab(role, item.tab))
  return <nav aria-label="Main workspace navigation" className={desktop ? "hidden space-y-1 md:block" :
    "plivex-review-mobile-menu fixed inset-x-0 bottom-0 z-[45] grid border-t bg-card md:hidden"}
    style={desktop ? undefined : { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
    {items.map(({ id, to, label, Icon }) => <Link key={id} to={to} aria-current={active === id ? "page" : undefined}
      className={(desktop ? "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm " :
        "flex min-h-[62px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] ") +
        (active === id ? "bg-[var(--ui-nova)] font-bold text-primary" : "font-medium text-foreground hover:bg-muted")}>
      <Icon aria-hidden="true" size={20}/><span>{label}</span>
    </Link>)}
  </nav>
}
