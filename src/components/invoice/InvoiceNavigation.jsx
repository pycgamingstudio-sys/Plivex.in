import { Link, useLocation } from "react-router-dom"
import { useRole } from "@/lib/roles"

const defaultViews = [
  ["All", "/workspace/sales"],
  ["Drafts", "/invoice-history?view=drafts"],
  ["History", "/invoice-history"],
  ["Shared links", "/invoice-shares"],
  ["Templates", "/templates"],
  ["Reminders", "/workspace/reminders"],
]

export default function InvoiceNavigation() {
  const { pathname, search } = useLocation()
  const { canAccessRoute, canAccessTab } = useRole()
  const searchParams = new URLSearchParams(search);
  const reminderMode = pathname === "/workspace/reminders" || (pathname === "/invoice-history" && searchParams.get("view") === "reminders");
  const views = reminderMode
    ? [["All", "/workspace/reminders"], ["History", "/invoice-history?view=reminders"], ...defaultViews.slice(1)]
    : defaultViews;
  const current = pathname === "/invoice-history" && searchParams.get("view") === "drafts"
    ? "/invoice-history?view=drafts" : pathname === "/invoice-history" && searchParams.get("view") === "reminders"
      ? "/invoice-history?view=reminders" : ["/", "/dashboard"].includes(pathname) ? "/workspace/sales" : pathname
  return <nav aria-label="Invoice workspace tabs" className="mb-3 flex flex-wrap gap-1 rounded-2xl border bg-card p-1.5">
    {views.map(([label, url]) => {
      const path = url.split("?")[0]
      if (path.startsWith("/workspace/") ? !canAccessTab("sales") : !canAccessRoute(path)) return null
      const selected = current === url
      return <Link key={url} to={url} aria-current={selected ? "page" : undefined}
        className={"flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold " +
          (selected ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted")}>{label}</Link>
    })}
  </nav>
}
