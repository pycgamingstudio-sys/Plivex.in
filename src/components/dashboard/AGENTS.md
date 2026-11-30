# Dashboard feature instructions

Read root AGENTS.md, REPOSITORY-MAP.md, MODULE-OWNERSHIP.md and DEPENDENCY-MAP.md before changing dashboard features.

- Dashboard tab components are active feature surfaces. Preserve route/tab names, props, role and feature gating, existing user workflows, and seven-country behavior.
- Keep parent components responsible for authorization, persistence, analytics refresh and cross-tab orchestration.
- Extract self-contained forms, dialogs and display components into a feature-owned subfolder; pass explicit callbacks and values instead of importing dashboard parent internals.
- Keep pure calculation/formatting helpers in tested domain utilities rather than duplicating them in JSX.
- SalesTab owns invoice/quotation list actions and persistence. The quotation form UI belongs in dashboard/sales/QuotationModal.jsx; its onSave callback must remain controlled by SalesTab.
- Do not introduce a second CRM, sales or inventory implementation. Check MODULE-OWNERSHIP.md and the active route before creating a new component.
- Do not add features to src/components/global/Global*Panel.jsx as a shortcut; those belong to the retired standalone Global Workspace UI unless a current active import proves otherwise.
- Run the focused feature tests, npm run test:global, npm run lint, npm run typecheck and npm run build when relevant.
