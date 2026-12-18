# People & Work — Audit and Delivery Plan

**Owner scope:** People & Work tab and its connected workforce/operations flows.
**Repository:** `pycgamingstudio-sys/Plivex.in`
**Working branch:** `feat/buy-stock-ultimate` (legacy branch name; product scope is People & Work)
**Audit date:** 2026-12-17
**Status:** Parts 1–5 implementation and verification passed on working branch head `7c39ac5620801ac93a01b04b16a56ad4fd89b29e`. PR #465 remains Draft and unmerged pending owner acceptance.

## Product boundary

This work covers five modules:
1. Team & Roles
2. HR
3. Payroll
4. Tasks & Projects
5. Approvals

The target is one cohesive Main Workspace capability, not five disconnected screens. Shared identity, workspace membership, permissions, audit events, notifications and approval decisions must remain consistent across all five.

## Repository constraints

- Preserve React 18 + Vite and Supabase/PostgreSQL architecture.
- Main Workspace is the only active workspace model; country settings are attributes of that workspace.
- Preserve all supported countries: IN, US, GB, AE, CA, AU and SG.
- Workspace identity and role must be derived from authenticated server context. Client-side role checks are presentation only.
- RLS, server-side command/RPC authorization, idempotency and auditability remain authoritative.
- Applied migrations are immutable; all schema changes must be additive.
- Do not deploy, mutate production data/secrets, or merge without the repository's release gates and owner approval.
- Reuse canonical modules and integrations; no duplicate employee, task, approval or membership stores.

## Existing implementation map and Part 1 findings

### Team & Roles
- Primary ownership is `src/components/team/`, `src/pages/TeamManagement.jsx`, team/access guards, team Edge Functions and RLS policies.
- Existing implementation already includes invitation creation, role changes, member removal, keyset pagination, realtime invalidation and database-level atomic membership mutation.
- The directory query is workspace-scoped and only enabled for admins. The server resolves workspace/owner scope from the authenticated identity.
- Role mutation and removal use a service-role-only atomic RPC; owner membership is locked and profile synchronization plus activity logging are transactional.
- The UI previously had a static table and role descriptions but no directory search or role/status filters. Part 2 adds these without replacing the secure backend contract.

### HR
- `src/components/workspace/WorkspaceHR.jsx` exists on the separate HR/payroll feature branch `feat/hr-payroll-global-uae-completion`; it is not established as merged Main baseline by this audit.
- The inspected UI currently combines HR and payroll into a single compact screen and directly queries a set of HR/payroll tables. Its forms are generated from a small control map and it uses the `main_workspace_hr_command` RPC for commands.
- The visible feature surface includes attendance check-in/out, leave requests/decisions, holidays, employee records, contracts, salary setup, draft rules, payroll runs, adjustments and payslips.
- UX/functional risks to validate in later parts: employee-vs-login identity separation, pagination (several reads are capped at 300), form validation and accessible feedback, date/currency/decimal semantics, empty/loading/error states, role-specific views, and actual command coverage.
- HR/payroll must be separated into clear workflows while sharing the canonical employee and employment records.

### Payroll
- Draft PR #446, **UAE HR & Payroll foundation and compliance adapters**, is open and Draft. Its UAE schema/adapters are being integrated into People & Work PR #465; neither PR is shipped functionality.
- PR #446 describes employee foundation, employment frameworks, effective-dated pay items, document expiry, limited gratuity preview, pension cohort classification and provider-neutral WPS preparation metadata.
- The UAE foundation's original unfinished areas included attendance-based payroll, shifts, leave accrual/encashment, statutory overtime, final settlement, payroll approvals/accounting, employee self-service and verified provider coverage outside UAE. Part 4 now adds UAE payroll run calculation, shared approvals/accounting and employee payslip access; remaining gaps are listed below.
- WPS preparation is metadata-only; it does not generate a compliant SIF file or transmit wages. Pension calculations fail closed when a reviewed, current rule is absent. No unverified statutory rate or provider capability may be invented.
- A country-aware payroll engine must not reuse invoice-tax APIs as employee payroll law or payroll provider coverage.

### Tasks & Projects
- Canonical task UI: `src/components/workspace/tasks/WorkspaceTasks.jsx`; model helpers: `taskModel.mjs`; styles: `workspace-tasks.css`.
- Existing capabilities include board view, search, filters, due-date ordering, task/project/member reads, record-linked tasks for invoices/customers/leads/tickets, comments, watchers and task/project creation/status changes through `main_workspace_task_command`.
- Writes use a stable retry key and server RPC. Task records are workspace-scoped; member assignment is role-gated in the UI, and server/RLS enforcement must be confirmed independently.
- The current task list query is capped at 200 rows; project/member loading and selected-task details are separate reads. Pagination, robust project lifecycle, milestones/dependencies, workload/capacity, recurring tasks, notifications and richer project reporting require explicit gap validation before being represented as available.
- Existing record-linked task integration is valuable and must be preserved.

### Approvals
- Approval capabilities already exist in the repository's shared approval/Nova domain and related migrations/branches; they must be reused rather than replaced with a parallel approvals subsystem.
- Approval decisions are security-sensitive: the server must resolve the active approver, workspace, permission, amount/threshold and current record state; decisions need idempotency and an immutable audit trail.
- Approval coverage for payroll, HR changes, project/task actions and purchasing/stock operations must be mapped to real command paths and database policies before declaring end-to-end coverage.
- The current audit has not yet proven every approval type, escalation, delegation, SLA, notification or cross-module approval path in the active Main baseline.

## Cross-module integration requirements

- Team & Roles is the identity and authorization source for all workforce modules.
- HR employee profiles must support workers who do not have a Plivex login; login membership is a separate optional relationship.
- Payroll must consume approved, effective-dated HR data and publish payslips only through authorized state transitions.
- Payroll posting must connect to accounting with balanced, idempotent journal entries and a traceable payroll-run reference.
- Tasks & Projects must link to business records and workforce assignments without duplicating customer, invoice, inventory or employee data.
- Approvals must be a shared workflow contract with per-domain policies, not a generic button that bypasses domain validation.
- All modules must respect workspace country, timezone, locale, currency and legal-employer context.

## Part 1 audit conclusion

**Confirmed:** all five domains have existing repository foundations; this is an integration, quality, UX and capability-completion program, not a greenfield rebuild.

**Known release blockers / caution areas:**
1. HR/payroll feature work is still represented by an open Draft PR (#446); it is not proof of merged or production-ready behavior.
2. The HR screen currently combines HR and Payroll and exposes a compact setup-oriented UI that needs a proper operational information architecture.
3. Payroll country compliance is uneven and must fail closed where a reviewed rule/provider contract is missing.
4. Tasks already have useful workspace-scoped command, linked-record, comment and watcher flows; preserve and extend them rather than replace them.
5. Approval integration and Team/Roles enforcement require deeper path-by-path verification before any security or completion claim.
6. No live signed-in browser acceptance, production database verification or production deployment was performed as part of the source audit.

## Part 2 — Team & Roles implementation

### Delivered in source
- Reworked the Team Management page into a clearer **Team & Roles** workspace surface while preserving the existing data hooks and server command paths.
- Added local directory search across member name, email and role.
- Added role and membership-status filters, a one-action clear state, and explicit no-match messaging.
- Added accessible labels, table column scopes, action labels, focus-visible treatment and larger touch targets.
- Distinguished Active, Accepted and Pending invite states in the directory.
- Made loaded-page scope explicit so local search does not falsely claim to search members that have not yet been fetched.
- Preserved the existing keyset pagination, realtime refresh, invitation, role-change and remove-member actions.

### Backend and security contract preserved
- `getWorkspaceTeam` authenticates the caller and delegates scope enforcement to `main_workspace_team_page`.
- `manageWorkspaceMember` delegates to `manage_main_workspace_member_atomic`; the atomic RPC is service-role-only and validates the authenticated actor's workspace and owner membership.
- Owner membership remains locked. Profile synchronization and audit logging remain in the same database transaction.
- No new permission path, role escalation, schema change, or duplicate membership store was introduced.

### Part 2 verification state
- Source edits committed to the working branch.
- CI validation, lint, typecheck, build, membership tests, desktop/mobile browser smoke tests, preview workflow and migration replay completed successfully on the Part 2 head.
- No production migration, production data mutation, Edge Function deployment or production release is claimed.

## Part 3 — Human Resources

### Gaps addressed
- The original employee table required every worker to have an auth.users login, preventing contractors and offline/non-platform staff from being represented.
- The original HR page combined HR operations and payroll, and its direct reads stopped at 300 rows without a visible truncation state.
- There was no complete department, shift assignment or private employee-document workflow in the HR surface.
- Leave requests did not have a database-level overlap guard.

### Delivered in source
- Added optional employee-to-login linking while preserving workspace-scoped employee identity. Employee records can represent employees, contractors, interns and temporary workers without creating a Plivex login.
- Added employee code, employment type/status, hire/termination dates, job title, work contact details, department and manager relationship.
- Added department directory, shift definitions, effective-dated employee shift assignments, and database overlap protection for shift assignments.
- Added private employee-document storage with a 10 MB PDF/JPG/PNG limit, employee-scoped read access, HR-manager upload permissions, metadata and expiry tracking.
- Added employee lifecycle, department, shift, assignment, leave-request, manual attendance, attendance-adjustment and document-registration operations through main_workspace_hr_lifecycle_command.
- Added employment contract management to the HR workspace while preserving the existing payroll data and approval commands.
- Attendance check-ins automatically link to the employee's effective shift assignment using that shift's timezone and scheduled weekdays; terminated employees cannot check in.
- Added database overlap protection for requested/approved leave periods; this also protects requests submitted through the pre-existing self-service HR command.
- Replaced the HR screen with a dedicated People & Work HR workspace: searchable/filterable employee directory, profile lifecycle, contracts, attendance, leave, holiday calendar, shifts and document expiry.
- Added bounded range pagination for HR table reads (up to 5,000 rows per table) with a visible safety-limit message.
- Moved the existing combined HR/payroll surface to /workspace/payroll to preserve current payroll operations while /workspace/hr becomes the HR workspace. PayrollCard links now point to the payroll route.
- Added automated helper tests and expanded the disposable PostgreSQL payroll/HR integration test for non-login employees, department creation, shift assignment overlap, leave overlap, server-side authorization, direct-write denial and shift-linked manual attendance.

### Backend and security contract
- New schema changes are additive; the previously applied HR/payroll migration is not edited.
- HR lifecycle writes require an active workspace member and the server-side hr.manage permission. Client role checks only control visibility; they do not authorize writes.
- New tables have RLS enabled and direct writes revoked from authenticated users; writes go through the security-definer command with workspace validation, idempotency and audit events.
- Employee documents are held in a private Storage bucket. HR permission is required to upload/manage; linked employees may read only their own files. No public document URLs are created.
- Existing payroll command, approvals, payslip publication and accounting posting logic are preserved behind the separate payroll route.
- Automatic leave accrual/balance calculations, statutory employment-law determinations and payroll statutory calculations are not invented in this HR Part. Those require reviewed country-specific policy sources and are not represented as available.
- The HR workspace is a functional employee/attendance/leave foundation; external time-clock integrations and automated document-expiry notifications are not claimed.
- Payroll actions are now isolated under /workspace/payroll; employee, attendance, leave and contract workflows live under /workspace/hr.
- The HR manager interface uses a server-verified permission lookup rather than guessing from the user's profile role. Employee document reads are scoped to active registered documents and the linked employee.
- Termination closes active employment contracts and shift assignments and blocks new attendance, leave and shift assignments for terminated employees.

### Part 3 verification state
- PostgreSQL Global Foundation migration replay and HR/payroll integration: PASS on code head c632197d, including HR authorization, direct-write denial, private document access, non-login employees, login linking, shift/leave overlap and termination lifecycle.
- Lint, typecheck, application build, CodeQL and isolated PR preview: PASS on code head c632197d.
- Desktop/mobile browser smoke tests: PASS on PR head d4e49011.
- No production migration, live employee data mutation, Storage upload against production, deployment or merge is claimed.

## Part 4 — Payroll

### Delivered in source
- Preserved the existing India monthly payroll command, approval and accounting path as a country-specific engine. India rules remain workspace-configured and must be verified by an accountant; no statutory rates are seeded or guessed.
- Routed the payroll workspace by country: India keeps its own payroll forms; UAE receives a separate UAE payroll operations surface; unsupported countries show a clear disabled state instead of reusing another country's calculations.
- Integrated the UAE employee, employment-framework, effective-dated pay-item, pension-cohort and provider-readiness data model from the earlier UAE draft work.
- Added a UAE monthly payroll run creation and calculation RPC. It requires an active full-period employment contract and a UAE payroll profile for every active UAE employee in the period; it fails closed for missing profiles, partial-period employment and unsupported worker categories.
- Included basic salary, fixed allowances, period-effective earnings/deductions and manually entered overtime items. For UAE/GCC nationals, payroll requires a current independently verified pension rule matching scheme, law cohort, employment sector and first-insured date. Expatriate pension is not guessed.
- Reused the shared payroll approval request and finalization path, then posts the payroll journal through the existing accounting ledger and publishes employee payslips.
- Added UAE manager payroll operations for employee profiles, variable pay items, pension classification/rule review, payroll runs, payslips and provider readiness; employees without HR manager permission can read only their own published payslips.
- Added stable retry handling for UAE pay-item creation, an AED currency invariant that locks country/base-currency changes after UAE payroll history exists, and a sanitized accountant review queue for pension rules, WPS provider specifications and masked payout references.

### Payroll boundaries that remain explicit
- India calculation is a configurable flat-rule foundation; full progressive TDS/slab regimes, every state-specific professional-tax rule, current statutory source synchronization and attendance/leave-driven payroll are not claimed.
- UAE attendance adjustments, paid/unpaid leave accrual/encashment, legally calculated overtime, partial-period proration, final settlement and framework-specific gratuity settlement are not part of the UAE payroll run. The gratuity amount is an illustrative preview only for MOHRE mainland full-time employees, not a final settlement.
- UAE WPS is provider-readiness metadata only. No SIF file is generated and no wages are transmitted. A real approved provider contract, credentials, current provider specification, certification and activation are still required.
- US, UK, Canada, Australia and Singapore payroll calculations remain disabled until their country-specific employee payroll rules and integrations are reviewed and implemented. Invoice-tax rules are not substituted for payroll law.
- No country is labelled payroll-compliant solely because a workspace country is selected.

### Part 4 verification state
- PostgreSQL Global Foundation migration replay and payroll integration: PASS on code head c632197d, including missing-pension-rule fail-closed behavior, idempotent pay-item retry, independent accountant review, approval decision through the service-role Edge Function boundary, balanced journal finalization, employee-only payslip access, masked review queue, WPS awaiting-activation state and AED currency lock.
- Static payroll tests, lint, typecheck, application build, CodeQL and isolated PR preview: PASS on code head c632197d.
- Desktop/mobile browser smoke tests: PASS on PR head d4e49011.
- No production payroll run, production journal, live payslip publication, provider activation, WPS transmission, deployment or merge is claimed.

### Part 3 verification state
- Source and additive migration committed to the working branch.
- Automated unit tests, SQL migration replay/integration tests, lint, typecheck, application build and desktop/mobile browser acceptance are pending on the current head.
- No production migration, live employee data mutation, Storage upload against production, deployment or merge is claimed.

## Part 5 — Tasks & Projects

### Delivered in source
- Preserved the existing workspace task command and added a separate server-authorized project execution RPC; existing task creation, status, comments, watchers, invoice follow-ups and record links remain on their original paths.
- Added project rename and safe archive. A project cannot be archived while it contains any active task that is not Done.
- Added project milestones with target dates and Todo / Doing / Done status.
- Added task dependencies within the same active project. The database rejects self-dependencies and transitive cycles; managers can add or remove dependency edges.
- Added a project execution view with milestone management, dependency management, project completion percentage, overdue count and workload summaries.
- Workload reports show open, in-progress and overdue task counts per active workspace member. Non-managers receive only their own workload summary.
- Added task-list pagination in 200-row pages instead of silently stopping at the first 200 records.
- New milestone/dependency tables have RLS and read-only authenticated grants; writes use the new permission-checked RPC and emit workspace audit events.
- Reporting filters task data through the existing linked-record visibility predicate. Project/task membership and workspace boundaries are checked server-side.

### Explicit boundaries
- Workload is a task-count summary, not timesheets, hour estimates, capacity planning or utilization forecasting.
- No Gantt/timeline scheduler, recurring tasks, automated task notifications, calendar sync, external project integrations or automatic dependency-driven task blocking is claimed.
- Task deletion remains outside this part; existing task status and record lifecycle paths are preserved.
- Project archive is a soft archive and is blocked until all active project tasks are Done. No restore workflow is included yet.

### Verification state
- New additive migration replay: PASS in isolated PostgreSQL Global Foundation CI.
- SQL integration: PASS for milestone creation/status, dependency creation, cycle rejection, authenticated RLS reads, non-manager denial, cross-workspace denial, employee-only workload, project rename and safe archive.
- `npm run test:global`, lint, typecheck, application build and unified build: PASS.
- CodeQL: PASS. Isolated PR preview deployment: PASS (dedicated preview Worker only).
- Migration-branch validation and desktop/mobile browser smoke tests: PASS. CI public and mocked-authenticated Playwright workflows: PASS.
- No production migration, task/project data mutation, production deployment or merge is claimed.

## Part 6 — Approvals

### Delivered in source
- Added the shared Approvals workspace at `/workspace/approvals` and linked it from workspace navigation.
- Added the latest-200 request queue, pending/history separation, sequential and parallel step visibility, decision notes, and approve/reject actions.
- Added policy listing and creation with minimum amount/currency, up to five sequential role levels, expiry and escalation settings.
- Added temporary permission delegation to active workspace members with selected permission keys, server-enforced 90-day maximum expiry, and early revocation.
- Reused the existing `workspace-approvals` Edge Function and approval tables/RPCs. No duplicate approval store or client-side authorization path was introduced.
- Payroll finalization already uses the shared approval request contract and is surfaced in the same queue.
- Added UI contract tests and documented the shared workflow's security and product boundaries in `docs/PEOPLE_WORK_APPROVALS.md`.

### Explicit boundaries
- This source change adds the shared approval user interface; it does not add new approval gates to every HR lifecycle or task/project mutation.
- HR leave decisions remain on their existing server-authorized HR command path pending a separate transactional migration to shared approval policies.
- The page does not execute payroll finalization, journal posting, payslip publication or other domain operations after a decision. Existing domain commands remain responsible for those actions.
- No production policy change, live approval decision, production data mutation, deployment or merge is included.

### Verification state
- Part 6 implementation and current-head verification passed on commit `3d7add3422a74c9e863efc2c0508fdc368b19cc3`.
- Five GitHub pull-request workflows completed successfully on that exact head: CI, Global Foundation CI, CodeQL Security Analysis, migration-branch validation, and isolated Cloudflare PR preview.
- These results verify the branch/preview only. They do not represent production deployment, live policy changes, production data mutation, or merge.

## Part 7 — Final integration, security and release-readiness

### Integration audit
- Team & Roles remains the shared workspace membership source. HR employee records retain a separate employee identity and may optionally link to a Plivex login; manager/member reads are workspace-scoped.
- HR and Payroll remain distinct routes. India and UAE payroll paths stay country-separated; unsupported payroll countries fail closed rather than borrowing another country's rules.
- Payroll continues to use the existing HR command, shared approval request, payroll finalization and accounting journal path. The approval queue records the decision; it does not itself post payroll journals or publish payslips.
- Tasks & Projects retain the existing task command and linked business-record model. Invoice follow-up task creation is opt-in and idempotent; project milestones/dependencies use the permission-checked project execution RPC.
- Approvals remains a shared workflow surface over the existing approval Edge Function, approval tables and database RPCs. No second approval store or client-side authorization mechanism is introduced.
- Main Workspace and country settings remain the workspace boundary; no retired global-workspace concept is reintroduced.

### Final verification gate
- Re-run the complete global unit/contract suite, HR/payroll/task SQL integration tests, lint, typecheck, application/unified builds, browser smoke tests, migration replay, CodeQL and PR preview on the final exact Part 7 commit.
- Inspect route registration and desktop/mobile navigation for Team, HR, Payroll, Tasks & Projects and Approvals.
- Confirm RLS/server authorization, workspace isolation, idempotency, audit trails, and country-specific fail-closed behavior remain covered by the existing SQL integration tests.
- Record each check against the exact final commit. A green build alone is not acceptance.
- No production migration, live payroll run, employee data change, approval policy change, production deployment or merge is included.

## Delivery plan

| Part | Scope | Completion gate |
|---|---|---|
| 1 | Audit all five modules, architecture, current PRs, risks and integration map | Audit recorded; no unsupported live/production claims |
| 2 | Team & Roles | Member lifecycle, role/permission boundaries, invitations, audit and responsive UX |
| 3 | HR | Employee directory, employment lifecycle, documents, attendance, leave, shifts, policies and self-service foundations |
| 4 | Payroll | India/UAE country-separated calculation paths, compensation, reviewed pension cohorts, approvals, payslips, accounting and fail-closed country gates |
| 5 | Tasks & Projects | Project lifecycle, task pagination, milestones, same-project dependencies, workload summaries, record links and collaboration |
| 6 | Approvals | Shared queue, policy configuration, multi-level decisions, audit and payroll approval visibility |
| 7 | Final integration & quality | Cross-module contract verification, accessibility/responsive UX, security/RLS, migration replay, browser E2E, lint, typecheck, builds, CodeQL and release-readiness audit |
| 8 | Ultimate final audit & hardening ledger | Reconcile all delivered capabilities, explicit non-delivered boundaries, exact-SHA acceptance gates and release restrictions; no Part 9 planned |

## Verification policy

A feature is only labelled **implemented** when source and the actual runtime path exist; **verified** requires the relevant automated and/or signed-in acceptance test; **live** requires independent production inspection. A successful build alone is not proof of business correctness.


## Part 8 — Ultimate final audit & hardening ledger

- Added `docs/PEOPLE_WORK_FINAL_PART_8.md` as the consolidated final integration contract, capability audit, release boundary and exact-commit acceptance checklist.
- Reconciled the actual scope across Team & Roles, HR, India/UAE Payroll, Tasks & Projects and shared Approvals.
- Explicitly recorded important non-delivered capabilities so they cannot be advertised as working: external time clocks, automatic leave accrual, document-expiry notifications, full statutory payroll coverage, WPS SIF/transmission, complete employee self-service, Gantt/recurring/calendar integrations, complete approval gates for every HR/task mutation, and approval history beyond the latest 200 queue results.
- Reaffirmed Main Workspace isolation, server-authoritative authorization, canonical employee/membership separation, payroll country fail-closed rules, accounting idempotency and approval/domain-command separation.
- No production deployment, production data mutation, provider activation or merge is included.
- Part 8 source documentation commit: `4ebac635afebd8a2e4a14ee710ea1c2a877ba25c`.
- **Verification status:** documentation committed; full Part 8 acceptance remains pending until all required workflows are run and inspected against the final Part 8 commit SHA.
- Part 8 is the final planned part; no Part 9 is planned.


## Part 8 website delivery

- Added `src/pages/WorkspacePeopleWork.jsx`, a responsive People & Work hub that renders the Part 8 blueprint inside the product rather than leaving it only in documentation.
- Added the protected `/workspace/people-work` route and exposed the hub in the People & Work app directory.
- Hub links open the existing Team & Roles, HR, Payroll, Tasks & Projects and Approvals destinations. No duplicate workflow or fake operational metric was introduced.
- Published the integration contract, capability boundaries, acceptance gate and production/release restrictions in the in-product page.
- Added contract assertions for route registration, blueprint sections and module destinations. Runtime/build/browser verification remains tied to the exact resulting commit and must pass before Part 8 is marked complete.
