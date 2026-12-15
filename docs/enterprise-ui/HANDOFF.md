# GOAL
Make Plivex easy to run from one phone and consistent on desktop.
Preserve every existing workflow and business result.

## STATUS TABLE
Evidence below is verified against the files and commit history in PR #440. PARTIAL means implementation exists but the full planned scope is not complete.

|Step|Name|Status|Last commit|Evidence|
|---|---|---|---|---|
|0|Audit|DONE|95649d2c3d|docs/enterprise-ui/AUDIT.md (route audit and dashboard failure analysis)|
|1|Design system|DONE|436e3a8b21|docs/enterprise-ui/DESIGN_SYSTEM.md; src/index.css; src/components/ui/workspace.jsx|
|2|Module registry|DONE|3a0cd25478|src/lib/moduleRegistry.js; src/lib/moduleRegistry.test.mjs|
|3|Navigation shell|PARTIAL|8cee83b516|src/components/workspace/WorkspaceHeader.jsx; src/components/MobileWorkspaceNav.jsx; src/global/tests/workspace-navigation-experience.test.mjs. Shell exists; navigation gaps remain.|
|4|All Apps|DONE|9560bee857|src/pages/WorkspaceApps.jsx; src/App.jsx; src/lib/nav.js|
|5|Home|DONE|cd9af3fd49|src/components/dashboard/DashboardTab.jsx; HomePins.jsx; ModuleSummaries.jsx; TodayBriefing.jsx; homePreferences.test.mjs|
|6|Merges|PARTIAL|afc5f6cf26|src/components/invoice/InvoiceNavigation.jsx; ReminderCentre.jsx; src/pages/InvoiceHistory.jsx. Banking, WhatsApp and Admin hub gaps remain.|
|7|Standard page layouts|NOT STARTED|—|No group-by-group PageShell rollout evidence in PR #440.|
|8|Record page template|NOT STARTED|—|No shared Overview/Activity/Related/Files/Notes template evidence.|
|9|Command bar and notifications|PARTIAL|44f01fb78f|src/components/workspace/WorkspaceSearch.jsx; WorkspaceHeader.jsx. Search/shortcut shell exists; full action execution and notification centre remain.|
|10|Nova UI|CANCELLED|Owner decision|Do not edit Nova UI, structure, components or logic. Navigation reachability only is allowed.|
|11|Polish|PARTIAL|436e3a8b21|docs/enterprise-ui/DESIGN_SYSTEM.md; src/index.css; src/components/ui/workspace.test.mjs. Full screen-by-screen responsive, dark-mode, accessibility and state coverage remains unverified.|
|12|Final QA|PARTIAL|afc5f6cf26|Focused tests and latest PR CI checks exist; full route, 360px all-screen, regression and before/after business-number QA is not complete.|

PR: [#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)

## IN PROGRESS
Branch: feature/enterprise-ui. PR #440 is open and draft; latest head at handoff update: afc5f6cf261310f2f0273a38fe93a40479f0a1fb.
Step 3 shell exists, but navigation destinations and reachability need completion. Step 6 currently links existing invoice views and moves reminder review into a dedicated centre; Banking, WhatsApp and Admin hub remain.
Step 9 has a search/shortcut shell but lacks the complete command actions and notification centre.

## NEXT STEP
Obtain a local checkout of feature/enterprise-ui, install dependencies, then continue Step 3 gaps first. Run the relevant focused tests and required repository checks before committing or pushing any source change. Do not use GitHub API file writes as a substitute for local test execution.

## DECISIONS
- Keep the current layout; do not ask for a layout choice.
- Keep the existing Home Quick actions cards and Manage card visibility.
- Nova is already finished by the owner. Step 10 is CANCELLED: do not restyle, restructure, or edit any Nova screen, component, or logic. Only ensure Nova is reachable from navigation, All Apps and the sparkle button, and that navigation changes do not break the Nova page.
- docs/enterprise-ui/NOVA_UI.md is not required and must not be created for this task.
- PR #411 (which contains PR #260) is merged. Its business changes remain untouched.
- Device-local pins avoid changes to tables and account data. No cross-device synchronization.
- Filter unavailable role tabs with existing canAccessTab. Keep Stock outside the five. Never simulate a workspace change using local storage.
- UI-only scope: preserve business logic, data, database tables, pricing, plans, entitlements, tax, ledger, permissions, RLS, checkout, payments, the seven countries and Main Workspace.
- No merge, deploy, live Supabase or Meta changes. Never print or log secrets.
- Keep light Home cards and existing Quick actions/visibility control. Preserve the approved group colours, fonts and design tokens.

## DONE EVIDENCE
PR #440 history confirms Step 0 audit, Step 1 design system, Step 2 module registry, Step 4 Apps and Step 5 Home commits and files listed in the status table.
The latest PR head had 9/9 GitHub check runs completed successfully when checked: CodeQL, Workers build, isolated migration replay, isolated foundation, owner-controls migration, JS/TS analysis, build, validate and isolated PR preview. This is CI evidence for that exact head only; it does not complete Step 12.
Earlier handoff records 21 focused checks and mocked Chromium checks at 360/390/820/1400px. These were previously reported; this session did not rerun them.

## UNVERIFIED / KNOWN BUGS
- No local repository checkout is available in this execution environment; local tests, lint, typecheck, build and browser QA cannot currently be run here.
- Step 3 complete navigation and Nova reachability are not verified end-to-end.
- Step 6 Banking, WhatsApp and Admin hub remain incomplete.
- Step 7, Step 8 and Step 9 full scope remain incomplete.
- Step 11 full-screen dark-mode, accessibility, loading/empty/error and performance coverage is unverified.
- Step 12 full regression, all-link destination validation, legacy URL redirects, no horizontal scroll across every screen at 360px, and business-number before/after comparison are unverified.
- Latest PR CI evidence applies to the head SHA above; rerun after new commits.
- The prior mocked browser checks are not a substitute for signed-in device testing.

## COMMANDS
npm ci --no-audit --no-fund
npm run dev
npm run build
npm run lint
npm run typecheck
node --test src/components/ui/workspace.test.mjs src/lib/moduleRegistry.test.mjs src/components/dashboard/homePreferences.test.mjs src/components/invoice/navigation.test.mjs
Also run npm run verify:repo-hygiene and node scripts/verify-architecture-boundaries.mjs, plus the affected suites documented in .github/workflows/ci.yml.

## GOTCHAS
Root package manifests belong at repository root. There is no npm test script. See .github/workflows/ci.yml. GitHub API access works, but the local git checkout previously failed with a TLS/network error; the current runtime has no repository working tree. Legacy GlobalApp is retired, while shared country code under src/global remains active. Read AGENTS.md and the relevant folder-level AGENTS.md before source edits.

## RESUME PROMPT
Read AGENTS.md, docs/enterprise-ui/MASTER_PLAN.md and this HANDOFF.md.
Continue on feature/enterprise-ui from NEXT STEP, preserving all owner decisions.
Do not touch business logic, data, permissions, billing, tax, or release functionality.
Run tests before each commit and push; never merge or deploy.
Report in simple Hinglish with phone checks, unverified items and the next step.
