import { Link, useLocation } from "react-router-dom"
import { House, ReceiptText, Users, Landmark, LayoutGrid, ClipboardCheck } from "lucide-react"
import { canAccessTab } from "@/lib/roles"
import { byModule, modules } from "@/lib/moduleRegistry"

export const primaryLinks = [
  { id: "home", to: "/workspace/dashboard", label: "Home", Icon: House },
  { id: "sales", to: byModule.invoices.route, label: "Sales", Icon: ReceiptText, tab: "sales" },
  { id: "customers", to: byModule.crm.route, label: "Customers", Icon: Users, tab: "crm" },
  { id: "money", to: byModule.books.route, label: "Money", Icon: Landmark, tab: "books" },
  { id: "approvals", to: "/workspace/approvals", label: "Approvals", Icon: ClipboardCheck },
  { id: "apps", to: "/workspace/apps", label: "Apps", Icon: LayoutGrid },
]

export default function MobileWorkspaceNav({ role, section, desktop = false }) {
  const { pathname } = useLocation()
  const moduleDestinations = modules.map(({ route, group }) => [route,
    group === "sell" ? "sales" : group === "customers" ? "customers" :
      group === "money" || group === "tax" ? "money" : "apps"])
  const legacyDestinations = [
    ...moduleDestinations,
    ["/", "home"], ["/dashboard", "home"], ["/workspace/dashboard", "home"],
    ["/invoice-builder", "sales"], ["/invoice-history", "sales"],
    ["/invoice-shares", "sales"], ["/workspace/reminders", "sales"],
    ["/workspace/contracts", "sales"], ["/service-catalog", "sales"],
    ["/platform/operations/sales-documents", "sales"],
    ["/platform/operations/recurring-invoices", "sales"],
    ["/client-database", "customers"], ["/crm", "customers"],
    ["/workspace/pipelines", "customers"], ["/workspace/support", "customers"],
    ["/workspace/campaigns", "customers"],
    ["/workspace/books", "money"], ["/payment-logs", "money"],
    ["/platform/finance/bank-accounting", "money"],
    ["/platform/finance/gst-compliance", "money"],
    ["/workspace/financial-intelligence", "money"],
    ["/workspace/reconciliation", "money"], ["/tax-summary", "money"],
    ["/inventory-procurement", "apps"], ["/workspace/stock", "apps"],
    ["/workspace/warehouses", "apps"], ["/workspace/purchase", "apps"],
    ["/workspace/hr", "apps"], ["/workspace/tasks", "apps"], ["/workspace/approvals", "approvals"],
    ["/workspace/reports", "apps"], ["/workspace/import", "apps"],
    ["/workspace/brief", "apps"], ["/workspace/signals", "apps"],
    ["/workspace/apps", "apps"], ["/platform/integrations/whatsapp-cloud", "apps"],
    ["/platform/security/enterprise-controls", "apps"],
    ["/platform/security/automation-approvals", "apps"],
    ["/platform/inventory/serial-traceability", "apps"],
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
