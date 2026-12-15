# GOAL
Make Plivex easy to run from one phone and consistent on desktop.  
Preserve every existing workflow and business result.

## STATUS TABLE
|Step|Name|Status|Last commit|PR|
|---|---|---|---|---|
|0|Audit|DONE|95649d2|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|1|Design system|DONE|436e3a8|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|2|Registry|DONE|3a0cd25|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|3|Navigation|IN PROGRESS|8cee83b|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|4|Apps|IN PROGRESS|20e7d4b|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|5|Home|IN PROGRESS|this snapshot|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|6|Merges|NOT STARTED|—|—|
|7|Page layout|NOT STARTED|—|—|
|8|Record page|NOT STARTED|—|—|
|9|Commands and notifications|NOT STARTED|—|—|
|10|Nova|NOT STARTED|—|—|
|11|Polish|NOT STARTED|—|—|
|12|QA|NOT STARTED|—|—|

## IN PROGRESS
44f01fb failed old four-label and inline country tests. Both updated to check the shared header and five labels. Focused rerun passed 5/5. WorkspaceHeader.jsx, MobileWorkspaceNav.jsx, Dashboard.jsx and AppLayout.jsx host the shared navigation. AuthContext exposes one current membership only. Keep the workspace panel read-only until a supported switching operation exists. Notification links await Step 9. Nova and invoice editor have dedicated layouts.

8cee83b browser smoke missed the Home heading after the rename. Restored h1 and updated the seven-country onboarding assertions. 9560bee failed source assertions for warehouse initialization and moved tax visibility. Restored original tax condition and warehouse default. Focused checks passed. src/pages/WorkspaceApps.jsx replaces More. /platform and /workspace/more redirect to /workspace/apps. Nested tools remain. Some tiles open a parent module. Test each in Step 12. No NOVA_UI.md at 8cee83b. Asked owner about Step 10.

HomePins.jsx and homePreferences.js persist six role-filtered choices on this browser per user and workspace. Stock is first when allowed. Two preference tests and 360px change/reload test passed. No backend storage added.

## NEXT STEP
Check current CI. Move DashboardTab.jsx widgets into their modules and register optional Home cards, then test role filtering, pin persistence, errors and quick actions. Keep main-workspace data reads and mutations unchanged.

## DECISIONS
- Device-local pins avoid changes to tables and account data. No cross-device synchronization.
- Filter unavailable role tabs with existing canAccessTab. Keep Stock outside the five. Never simulate a workspace change using local storage.
- Owner scope in MASTER_PLAN.md applies verbatim. UI only on feature/enterprise-ui to preserve seven countries, Main Workspace, data, access, release functionality and financial results. No merge, live Supabase, Meta or secrets.
- Retain light Home cards, Quick actions and visibility control for continuity. Relocate only the nine specified widgets and offer them off by default to reduce clutter.
- Use one #1749D8 primary with #123BB0 pressed, white canvas, soft consistent group colours per plan, red for exceptions only, no harsh gradients or coloured top edges for clarity. Bundle Jakarta headings/numbers and Inter body for consistency.
- Five destinations, Stock pinned, six personal workspace pins, persistent unobstructed Nova, real titles, workspace/search/create/bell/avatar header and desktop groups for predictable access.
- Ten groups with one home per module, role filtering, visible Pro locks, owner-only controls, redirects and distinct Tickets/Help center to preserve access and orientation.
- Briefing capped at three lines, four metrics, pins, conditional attention, quick actions and setup. Keep Retry in modules to avoid Home errors.
- Nova WhatsApp is app-user only for privacy. Ask before Step 10 if NOVA_UI.md is missing.
- Follow steps in order with small tested commits, handoff, changelog and phone reports to support interruption. Stop safely on low credits.

## DONE EVIDENCE
GitHub reports #411 merged. Branch created from 30b6e7a. 15e44f8 passed CI (including lint, typecheck, default and unified builds, browser workflows), Global Foundation CI, CodeQL, migration validation and preview. 95649d2 passed all five workflows too. Step 1 isolated node tests passed 2/2. Local Chromium fixture passed 360px light/dark overflow, font loading, keyboard tab switching and Retry. 436e3a8 fixed the incorrect dependency paths in 2e03f0f and passed all five workflows. Registry and UI node tests passed 5/5 locally. 3a0cd25 passed all five workflows. Navigation subset 12/12 and mocked header fixture at 360/390/820/1400px passed overflow, Ctrl+K, dialogs and Escape. 8cee83b passed CI, Global Foundation CI, preview and CodeQL. Apps 13 local tests passed plus a mocked directory at four widths (search, clear, 10 groups, locks, no owner tools). Static inventory check matched 74/74 route declarations plus 21 tool entries.

## UNVERIFIED / KNOWN BUGS
Signed-in mobile bar, deployed widget error codes, all success metrics and latest CI. Reconcile absent from tab permissions. Sales and AI link visibility mismatches. See AUDIT.md.

## COMMANDS
npm ci --no-audit --no-fund · npm run dev · npm run build · npm run lint · npm run typecheck  
Run node --test src/components/ui/workspace.test.mjs src/lib/moduleRegistry.test.mjs. Tests use npm run test:architecture, npm run test:membership, npm run test:workspace, npm run test:invoice-utils, npm run test:global, npm run test:assistant and npm run test:nova-action-validation. Also run npm run verify:repo-hygiene and node scripts/verify-architecture-boundaries.mjs.

## GOTCHAS
Root package manifests belong at repository root. No npm test script. See .github/workflows/ci.yml. Direct checkout hit TLS failure here. Use GitHub PR checks. Legacy GlobalApp retired, shared country code active. Read AGENTS.md.

## RESUME PROMPT
Read AGENTS.md, docs/enterprise-ui/MASTER_PLAN.md and HANDOFF.md.  
Continue on feature/enterprise-ui at NEXT STEP.  
Preserve business behaviour and release work. Never merge or access live Supabase or Meta.  
Test, update handoff and changelog, commit and push each small change.  
Report in Hinglish with phone checks, unverified items and next step.
