# Workspace lifecycle and naming policy

## Active product model
**Main Workspace is the only active Plivex workspace model.** It is the shared workspace used by all seven supported countries. The selected workspace country controls regional tax, currency, localization, invoice and compliance behavior; it does not create a separate Global Workspace.

New workspace features, onboarding, routes, permissions, AI tools and data operations must use the authenticated Main Workspace and its established workspace identity/context.

## Retired concept
The former standalone **Global Workspace** application/concept is **RETIRED**:
- Do not create or revive a separate Global Workspace product, onboarding flow, route tree or provisioning path.
- Do not add code branching on a separate Global Workspace identity such as isGlobalWorkspace.
- Do not extend the old standalone src/global/GlobalApp.jsx UI. Current src/App.jsx mounts the unified Main Workspace routes, and current regression tests assert that GlobalApp is not mounted.
- Keep the old component as legacy-review material until imports, external callers, deployment artifacts and rollback requirements are proven absent. Retirement is not permission for blind deletion.

## Critical naming distinction
The retired product concept is not the same as the code namespace src/global/ or the word global in every symbol.

These remain active or may remain active for Main Workspace:
- shared country registry and capability matrix;
- multi-country tax and invoice rules;
- currency precision, exchange rates and localization;
- accounting, reconciliation and invoice domain logic;
- UnifiedWorkspaceOnboarding and other unified Main Workspace flows;
- server functions and schema objects still serving active routes or historical compatibility.

Do not delete/rename src/global/, src/components/global/, global.* database objects, or global-* Edge Functions as a blanket cleanup. Determine each one's live call sites and role first.

## AI implementation rule
When asked to add/change a workspace feature:
1. Start from the Main Workspace route and authenticated workspace context.
2. Resolve country behavior from the selected workspace country using existing country rules.
3. Reuse current domain services and server-side authorization.
4. Add/update tests proving all supported country contexts continue to use the same Main Workspace shell.
5. Do not route the feature through the retired standalone Global Workspace UI.

## Evidence and maintenance
Current source-level evidence includes src/App.jsx mounting shared routes and src/global/tests/global-app-isolation.test.mjs / unified-app-shell.test.mjs asserting that GlobalApp is not mounted. Re-run these tests after routing or workspace architecture changes.
