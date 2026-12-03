# Workspace lifecycle and naming policy

## Active product model

**Main Workspace is the only active Plivex workspace product.** It is the shared workspace used by all seven supported countries. The selected workspace country controls regional tax, currency, localization, invoice and compliance behavior; it does not create a separate standalone Global Workspace product.

New workspace features, onboarding, routes, permissions, AI tools and data operations must use the authenticated Main Workspace and its established workspace identity/context.

## Retired standalone product

The former standalone **Global Workspace application is RETIRED**:
- Its old UI entrypoint `src/global/GlobalApp.jsx` is retained only as historical source; active application routing must not import or mount it.
- The non-unified legacy Global edition landing gate must show the retirement notice instead of the old application.
- Do not create or revive a separate Global Workspace product, onboarding flow, route tree or provisioning path.
- Do not add new code branching on a separate standalone Global Workspace identity.
- Do not add features to the old standalone Global UI panels.

## Critical naming distinction

The retired standalone product is **not** the same as Global-country workspaces inside the unified Main Workspace, nor the same as the code namespace `src/global/` or every symbol containing the word global.

These remain active and protected:
- Global-country workspaces inside the unified Main Workspace;
- shared country registry and capability matrix;
- multi-country tax and invoice rules;
- currency precision, exchange rates and localization;
- accounting, reconciliation and invoice domain logic;
- UnifiedWorkspaceOnboarding and other unified Main Workspace flows;
- Main Workspace analytics, including the non-India Nova analytics bridge through `legacy_global_workspace_id`;
- server functions and schema objects still serving active routes or historical compatibility.

Do not delete/rename `src/global/`, `src/components/global/`, global schema objects, or `global-*` Edge Functions as a blanket cleanup. Determine each one's live call sites and role first.

## AI implementation rule

When asked to add/change a workspace feature:
1. Start from the Main Workspace route and authenticated workspace context.
2. Resolve country behavior from the selected workspace country using existing country rules.
3. Reuse current domain services and server-side authorization.
4. Preserve all supported country contexts inside the same Main Workspace shell.
5. Never route new work through the retired standalone Global Workspace UI.
6. Do not treat Main Workspace Global-country workspaces or their analytics as retired.

## Evidence and maintenance

The source-level guard is in `src/components/HomeGate.jsx`: the retired non-unified Global edition displays a static retirement notice and does not lazy-load GlobalApp. Regression coverage is in `src/global/tests/global-app-isolation.test.mjs` and `src/global/tests/unified-app-shell.test.mjs`.
