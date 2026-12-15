import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { supabase } from "@/api/backendClient"

// Home reads saved results only. Recalculation and alert actions stay in the module.
export default function TodayBriefing({ user, items }) {
  const [brief, setBrief] = useState(null)
  const [signal, setSignal] = useState(null)
  const workspace = user?.workspace_id
  const owner = items.some(item => item.id === "brief")
  const signals = items.some(item => item.id === "signals")
  useEffect(() => {
    let current = true
    if (!workspace) return
    if (owner) supabase.rpc("main_workspace_owner_brief", { w: workspace })
      .then(({ data, error }) => { if (current && !error) setBrief(data) })
    if (signals) supabase.rpc("main_workspace_list_business_insights", { p_workspace_id: workspace, p_limit: 30 })
      .then(({ data, error }) => {
        if (current && !error && data?.ok && Array.isArray(data.insights))
          setSignal(data.insights.find(row => row.status === "open"))
      })
    return () => { current = false }
  }, [workspace, owner, signals])

  const lines = []
  if (owner && brief?.tasks > 0) lines.push(["/workspace/tasks", brief.tasks + " tasks past their due date"])
  if (signals && signal?.title) lines.push(["/workspace/signals", signal.title])
  if (owner && brief?.tickets?.late > 0 && items.some(item => item.id === "tickets"))
    lines.push(["/workspace/support", brief.tickets.late + " tickets past SLA"])
  if (owner && brief?.stock > 0 && items.some(item => item.id === "stock" && item.enabled))
    lines.push(["/workspace/stock", brief.stock + " products at or below their low stock threshold"])
  if (!lines.length) return null
  return <div className="ui-panel" data-module-group="nova">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-heading font-bold">Today’s briefing</h2>
      {owner && <Link to="/workspace/brief" className="text-sm font-semibold text-primary">Owner brief</Link>}
    </div>
    {lines.slice(0, 3).map(([to, label]) => <Link key={to} className="block truncate py-2 text-sm hover:underline" to={to}>{label}</Link>)}
  </div>
}
