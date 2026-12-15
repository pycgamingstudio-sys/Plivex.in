# Main Workspace design system

Use src/components/ui/workspace.jsx as the shared entry point. src/index.css owns the tokens and imports local Fontsource variable files through Vite. There is no runtime font service. Inter sets body text. Plus Jakarta Sans sets headings and amounts. System fallback remains available for scripts outside the bundled ranges.

## Visual rules

- The light primary is #1749D8, expressed once as HSL channels in --primary for Tailwind opacity. --plivex-brand derives from it. Pressed controls use --plivex-brand-hover (#123BB0). Dark mode inherits the existing .dark selector with a lighter action colour. Keep the existing workspace preference.
- Use white pages with quiet tinted panels. No gradients or coloured top edges. Red is reserved for errors, overdue status and alerts. Use text as well as colour.
- Pass the same group to headers, Home panels and Apps. Do not duplicate colours in route data.

|Group key|Light tint|Dark tint|
|---|---|---|
|sell|#eff0ff|#292d50|
|customers|#e7f7ed|#163931|
|stock|#fff4db|#423320|
|money|#def7f4|#113839|
|tax|#def7f4|#113839|
|people|#fcecf3|#41283a|
|insights|#edf4fa|#243347|
|nova|#eaf1ff|#1b3358|
|connect|#e9f6fc|#193649|
|settings|#f2f4f8|#263043|

--ui-gap is 12px, --ui-pad adapts from 16 to 24px, --ui-radius is 16px. --ui-shadow softens light surfaces only. Body is 16px, --ui-caption 14px, --ui-title 22–30px and --ui-value 20–28px at the default root size. Use tabular numbers and allow long labels to wrap.

## Component contracts

|Component|Usage|
|---|---|
|PageShell|Pass title, group, one action and optional filters. Use as="section" inside an existing main landmark. Bottom clearance includes safe area.|
|MetricCard|Pass label, preformatted value, optional detail and group. Never calculate business figures in the component.|
|ModuleCard|Use title, icon, group, description and to. Supply onUnlock from the canonical paywall only for a locked item. Omit unauthorized items before rendering.|
|DataRow|Place inside a list. Pass title, subtitle, value and actions.|
|Tabs|Pass a unique accessible label and items with id, label and content. Radix handles keyboard operation. Use value and onValueChange for URL-backed views.|
|EmptyState|Give a title, explanation and permitted action.|
|ErrorState|Pass a safe message, onRetry and busy. Use inside modules only.|
|Skeleton|Use existing primitive inside a labelled busy region. Match the final dimensions.|
|Badge and Button|Reuse existing variants. Give icon-only actions an accessible name. Use type="button" outside submission and min-h-11 for mobile.|
|Dialog|Reuse DialogTrigger, DialogContent, DialogTitle, DialogDescription and DialogClose. Preserve focus return.|
|Toast|Use existing toast or useToast with the mounted Toaster. Never create a second notification provider.|

## Check before adoption

Run `node --test src/components/ui/workspace.test.mjs` after npm ci. Verify tab arrow keys, Retry, long labels, light and dark, focus and 360px overflow. Existing screens still need migration and visual review. Keep shared controls free of access decisions, financial rules and server calls.
