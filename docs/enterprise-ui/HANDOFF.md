# GOAL
Make Plivex easy to run from one phone and consistent on desktop.  
Preserve every existing workflow and business result.

## STATUS TABLE
|Step|Name|Status|Last commit|PR|
|---|---|---|---|---|
|0|Audit|IN PROGRESS|—|—|
|1|Design system|NOT STARTED|—|—|
|2|Registry|NOT STARTED|—|—|
|3|Navigation|NOT STARTED|—|—|
|4|Apps|NOT STARTED|—|—|
|5|Home|NOT STARTED|—|—|
|6|Merges|NOT STARTED|—|—|
|7|Page layout|NOT STARTED|—|—|
|8|Record page|NOT STARTED|—|—|
|9|Commands and notifications|NOT STARTED|—|—|
|10|Nova|NOT STARTED|—|—|
|11|Polish|NOT STARTED|—|—|
|12|QA|NOT STARTED|—|—|

## IN PROGRESS
Step 0. Write docs/enterprise-ui/AUDIT.md from src/App.jsx, active navigation, widget queries and public sources.

## NEXT STEP
Trace actual routes and guards from src/App.jsx, compare public live evidence with source, check the five widget failures and document competitor assumptions in AUDIT.md. Run CI.

## DECISIONS
- Owner scope in MASTER_PLAN.md applies verbatim. UI only on feature/enterprise-ui to preserve seven countries, Main Workspace, data, access, release functionality and financial results. No merge, live Supabase, Meta or secrets.
- Retain light Home cards, Quick actions and visibility control for continuity. Relocate only the nine specified widgets and offer them off by default to reduce clutter.
- Use one #1749D8 primary with #123BB0 pressed, white canvas, soft consistent group colours per plan, red for exceptions only, no harsh gradients or coloured top edges for clarity. Bundle Jakarta headings/numbers and Inter body for consistency.
- Five destinations, Stock pinned, six personal workspace pins, persistent unobstructed Nova, real titles, workspace/search/create/bell/avatar header and desktop groups for predictable access.
- Ten groups with one home per module, role filtering, visible Pro locks, owner-only controls, redirects and distinct Tickets/Help center to preserve access and orientation.
- Briefing capped at three lines, four metrics, pins, conditional attention, quick actions and setup. Keep Retry in modules to avoid Home errors.
- Nova WhatsApp is app-user only for privacy. Ask before Step 10 if NOVA_UI.md is missing.
- Follow steps in order with small tested commits, handoff, changelog and phone reports to support interruption. Stop safely on low credits.

## DONE EVIDENCE
GitHub reports #411 merged. Branch created from 30b6e7a. No runtime changes.

## UNVERIFIED / KNOWN BUGS
Live UI, widget causes, all success metrics and branch CI pending.

## COMMANDS
npm ci --no-audit --no-fund · npm run dev · npm run build · npm run lint · npm run typecheck  
Tests use npm run test:architecture, npm run test:membership, npm run test:workspace, npm run test:invoice-utils, npm run test:global, npm run test:assistant and npm run test:nova-action-validation. Also run npm run verify:repo-hygiene and node scripts/verify-architecture-boundaries.mjs.

## GOTCHAS
No npm test script. See .github/workflows/ci.yml. Direct checkout hit TLS failure here. Use GitHub PR checks. Legacy GlobalApp retired, shared country code active. Read AGENTS.md.

## RESUME PROMPT
Read AGENTS.md, docs/enterprise-ui/MASTER_PLAN.md and HANDOFF.md.  
Continue on feature/enterprise-ui at NEXT STEP.  
Preserve business behaviour and release work. Never merge or access live Supabase or Meta.  
Test, update handoff and changelog, commit and push each small change.  
Report in Hinglish with phone checks, unverified items and next step.
