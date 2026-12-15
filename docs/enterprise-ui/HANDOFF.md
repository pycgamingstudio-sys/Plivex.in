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
|4|Apps|DONE|20e7d4b|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|5|Home|DONE|cd9af3f|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|6|Merges|IN PROGRESS|this snapshot|[#440](https://github.com/pycgamingstudio-sys/Plivex.in/pull/440)|
|7|Page layout|NOT STARTED|—|—|
|8|Record page|NOT STARTED|—|—|
|9|Commands and notifications|NOT STARTED|—|—|
|10|Nova|NOT STARTED|—|—|
|11|Polish|NOT STARTED|—|—|
|12|QA|NOT STARTED|—|—|

## IN PROGRESS
Current shell spans WorkspaceHeader.jsx, MobileWorkspaceNav.jsx, Dashboard.jsx and AppLayout.jsx. AuthContext exposes a single membership. Header shows workspace and entity links without impersonating another workspace. Bell links await Step 9. Apps replaces More with redirects. HomePins.jsx stores up to six user/workspace pins on device. DashboardTab.jsx retains Quick actions and visibility. ModuleSummaries.jsx mounts widgets on their own pages. TodayBriefing.jsx reads saved results. See AUDIT.md for the original routes.

Step 6a. InvoiceNavigation.jsx links the existing guarded views. InvoiceHistory.jsx reads the drafts query. ReminderCentre.jsx uses the original review and confirmation logic with a compact Home link. History remains per invoice.

## NEXT STEP
Verify latest PR checks. Group WorkspaceBankAccounting.jsx under Banking, reuse NovaWhatsAppDialog in WorkspacePlatformPage.jsx and link the guarded settings destinations. Preserve role gates, field state and old URLs. Run the commands below.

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
GitHub #411 merged. All five workflows passed on 15e44f8, 95649d2, 436e3a8, 3a0cd25 bbbe509 and cd9af3f. Later fixes cover the heading, five labels, regional tax menu and warehouse defaults. 20e7d4b passed migration/browser validation, preview, CodeQL and global checks. Its main CI was superseded. Locally 21 focused checks passed. Isolated Chromium at 360/390/820/1400px passed Apps overflow, role hiding, search, clear and keyboard menu checks. At 360px pins survived reload and all nine optional checkboxes started off. These are mocked fixtures.

## UNVERIFIED / KNOWN BUGS
NOVA_UI.md absent, owner asked for layout. Dedicated Nova and invoice editor shells, some parent destinations, live signed-in mobile bar, deployed widget error codes, all success metrics and latest CI. Reconcile absent from tab permissions. Sales and AI link visibility mismatches. See AUDIT.md.

## COMMANDS
npm ci --no-audit --no-fund · npm run dev · npm run build · npm run lint · npm run typecheck  
Run node --test src/components/ui/workspace.test.mjs src/lib/moduleRegistry.test.mjs src/components/dashboard/homePreferences.test.mjs src/components/invoice/navigation.test.mjs. Tests use npm run test:architecture, npm run test:membership, npm run test:workspace, npm run test:invoice-utils, npm run test:global, npm run test:assistant and npm run test:nova-action-validation. Also run npm run verify:repo-hygiene and node scripts/verify-architecture-boundaries.mjs.

## GOTCHAS
Root package manifests belong at repository root. No npm test script. See .github/workflows/ci.yml. Direct checkout hit TLS failure here. Use GitHub PR checks. Legacy GlobalApp retired, shared country code active. Read AGENTS.md.

## RESUME PROMPT
Read AGENTS.md, docs/enterprise-ui/MASTER_PLAN.md and HANDOFF.md.  
Continue on feature/enterprise-ui at NEXT STEP.  
Preserve business behaviour and release work. Never merge or access live Supabase or Meta.  
Test, update handoff and changelog, commit and push each small change.  
Report in Hinglish with phone checks, unverified items and next step.
