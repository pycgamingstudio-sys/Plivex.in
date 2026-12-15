import { Link } from "react-router-dom"
import * as TabsPrimitive from "@radix-ui/react-tabs"
import { Button } from "./button"
import { Lock } from "lucide-react"
import { Badge } from "./badge"

export { Button, Badge }
export { Skeleton } from "./skeleton"
export { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger, DialogClose } from "./dialog"
export { Toast, ToastTitle, ToastDescription, ToastAction, ToastClose } from "./toast"
export { toast, useToast } from "./use-toast"

export function PageShell({ title, subtitle, icon: Icon, group, action, filters, children, as: Container = "main" }) {
  return <Container className="ui-page">
    <header data-module-group={group} className="ui-panel flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {Icon && <Icon className="shrink-0 text-primary" size={24} aria-hidden="true" />}
        <div className="min-w-0">
          <h1 className="ui-heading">{title}</h1>
          {subtitle && <p className="ui-caption mt-1">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex min-w-0 max-w-full flex-wrap gap-2">{action}</div>}
    </header>
    {filters}
    {children}
  </Container>
}

export function MetricCard({ label, value, detail, group }) {
  return <dl className="ui-panel" data-module-group={group}>
    <dt className="text-sm font-medium">{label}</dt>
    <dd className="ui-value mt-2">{value}</dd>
    {detail != null && <dd className="ui-caption mt-1">{detail}</dd>}
  </dl>
}

export function ModuleCard({ title, description, icon: Icon, group, to, state, onAction, onUnlock, lockLabel = "Available in Pro" }) {
  const content = <>
    {Icon && <Icon aria-hidden="true" size={22} />}
    <span className="min-w-0 flex-1">
      <span className="block font-heading font-bold">{title}</span>
      {description && <span className="ui-caption block">{description}</span>}
    </span>
    {onUnlock && <Badge variant="outline" className="gap-1"><Lock aria-hidden="true" size={12} />{lockLabel}</Badge>}
  </>
  const props = { "data-module-group": group, className: "ui-panel flex w-full flex-wrap items-center gap-3 text-left" }
  return onUnlock || onAction
    ? <button type="button" {...props} onClick={onUnlock || onAction}>{content}</button>
    : <Link {...props} to={to} state={state}>{content}</Link>
}

export function DataRow({ title, subtitle, value, actions }) {
  return <li className="flex min-h-12 flex-wrap items-center gap-3 border-b py-3">
    <div className="min-w-0 flex-auto">
      <div className="font-semibold">{title}</div>
      {subtitle && <div className="ui-caption">{subtitle}</div>}
    </div>
    <div className="min-w-0 font-heading tabular-nums">{value}</div>
    {actions}
  </li>
}

export function Tabs({ label, items, ...props }) {
  return <TabsPrimitive.Root defaultValue={items[0]?.id} {...props}>
    <TabsPrimitive.List aria-label={label} className="flex flex-wrap gap-2">
      {items.map(({ id, label: name }) => <TabsPrimitive.Trigger key={id} value={id}
        className="min-h-11 rounded-lg px-3 text-sm font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
        {name}
      </TabsPrimitive.Trigger>)}
    </TabsPrimitive.List>
    {items.map(({ id, content }) => <TabsPrimitive.Content className="mt-3" key={id} value={id}>{content}</TabsPrimitive.Content>)}
  </TabsPrimitive.Root>
}

export function EmptyState({ title, description, action }) {
  return <section className="ui-panel space-y-2 text-center">
    <h2 className="font-heading font-bold">{title}</h2>
    <p className="ui-caption">{description}</p>
    {action}
  </section>
}

export function ErrorState({ message, onRetry, busy = false }) {
  return <section className="ui-panel space-y-3" aria-busy={busy}>
    <p role="alert">{message}</p>
    <Button type="button" className="min-h-11" onClick={onRetry} disabled={busy}>
      {busy ? "Retrying…" : "Retry"}
    </Button>
  </section>
}
