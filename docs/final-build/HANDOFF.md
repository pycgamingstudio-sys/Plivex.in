# Goal
Extend Main Workspace for owners and invited employees.
Keep all changes on feature/final-build. Base d944364269df3eb8ba5ae118875475b052326d7f includes merged #440 and #411.

|Phase|State|Evidence|
|---|---|---|
|0 Instructions|Recorded|MASTER_PROMPT.md, PLAN.md|
|1 Design|In progress|Audit pending|
|2 Onboarding|Not started|Read before editing|
|3 Messages|Not started|Read before editing|
|4 Plans|Blocked|Separate VERIFIED required|
|5 QA|Pending|PHONE.md|

## NEXT STEP
Inspect workspace header, loader, plan logo consumers, style tokens, mobile navigation and tests. Add scoped branding and motion with a focused test.

## Decisions
- #1749D8 and pressed #123BB0 on white with rounded light tints and no gradients or top stripes for visual consistency.
- Bundled Plus Jakarta Sans for headings and numbers, Inter for body for reliable offline typography.
- Free, Plus (legacy Basic), Pro, Business and Enterprise are marks only. Keep the base logo intact and customer output neutral.
- Only participants may read private messages. No admin or Nova bypass because team membership alone conveys no private chat access.
- Main Workspace only. Preserve Nova, pricing, permissions, tax, ledger and seven countries. No live changes or merges. Sandbox only after gate.

## UNVERIFIED
All new behavior, hosted checks, phone, 4G, accountant and provider testing. No local checkout. GitHub-only batches.
## Commands
npm ci --no-audit --no-fund
npm run dev
npm run verify:repo-hygiene
node scripts/verify-architecture-boundaries.mjs
npm run lint
npm run typecheck
npm run build
node --test src/components/ui/workspace.test.mjs src/lib/moduleRegistry.test.mjs

## RESUME PROMPT
Read AGENTS.md, enterprise-ui and final-build plans and handoffs.
Use feature/final-build only. Check head and hosted checks.
Follow the newest NEXT STEP and commit tested batches.
Never merge, deploy, log secrets or touch live providers.
Wait for separate VERIFIED before Phase 4. Update evidence and next step.
