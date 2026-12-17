# Buy & Stock — Audit and Delivery Plan

**Owner scope:** Buy & Stock tab and its connected workforce/operations flows.
**Repository:** `pycgamingstudio-sys/Plivex.in`
**Working branch:** `feat/buy-stock-ultimate` (branched from `main`)
**Audit date:** 2026-12-17
**Status:** Part 1 source audit recorded; no production changes.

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

## Existing implementation map and findings

### Team & Roles
- Primary ownership is `src/components/team/`, team/access guards, team Edge Functions and RLS policies (per `docs/architecture/MODULE-OWNERSHIP.md`).
- The module must be evaluated as an identity/authorization foundation for HR, Payroll, Tasks and Approvals—not merely a member list.
- Critical acceptance requirement: UI visibility never substitutes for server/database authorization; role and workspace membership must be enforced at every read/write boundary.
- Detailed component-by-component visual and interaction verification remains a follow-on implementation task.

### HR
- `src/components/workspace/WorkspaceHR.jsx` exists on the separate HR/payroll feature branch `feat/hr-payroll-global-uae-completion`; it is not established as merged Main baseline by this audit.
- The inspected UI currently combines HR and payroll into a single compact screen and directly queries a set of HR/payroll tables. Its forms are generated from a small control map and it uses the `main_workspace_hr_command` RPC for commands.
- The visible feature surface includes attendance check-in/out, leave requests/decisions, holidays, employee records, contracts, salary setup, draft rules, payroll runs, adjustments and payslips.
- UX/functional risks to validate in later parts: employee-vs-login identity separation, pagination (several reads are capped at 300), form validation and accessible feedback, date/currency/decimal semantics, empty/loading/error states, role-specific views, and actual command coverage.
- HR/payroll must be separated into clear workflows while sharing the canonical employee and employment records.

### Payroll
- Draft PR #446, **UAE HR & Payroll foundation and compliance adapters**, is open and Draft. It must be treated as work-in-progress, not shipped functionality.
- PR #446 describes employee foundation, employment frameworks, effective-dated pay items, document expiry, limited gratuity preview, pension cohort classification and provider-neutral WPS preparation metadata.
- PR #446 explicitly lists unfinished areas: attendance-based payroll, shifts, leave accrual/encashment, statutory overtime, final settlement, payroll approvals/accounting, employee self-service and verified payroll provider coverage outside UAE.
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
6. No live signed-in browser acceptance, production database verification or production deployment was performed as part of this source audit.

## Delivery plan

| Part | Scope | Completion gate |
|---|---|---|
| 1 | Audit all five modules, architecture, current PRs, risks and integration map | This audit recorded; no unsupported live/production claims |
| 2 | Team & Roles | End-to-end member lifecycle, role/permission matrix, invitations, access boundaries, audit and responsive UX |
| 3 | HR | Employee directory, employment lifecycle, documents, attendance, leave, shifts, policies and self-service foundations |
| 4 | Payroll | Country-aware payroll core, compensation, deductions, approvals, payslips, accounting and compliance capability gates |
| 5 | Tasks & Projects | Projects, boards/lists, planning, assignments, workload, milestones, record links, collaboration and reporting |
| 6 | Approvals | Unified workflow, policies, multi-level routing, delegation, escalation, evidence and decision audit |
| 7 | Cross-module integration | Verified employee/member, payroll/accounting, tasks/records, approvals and notification integrations |
| 8 | Final quality & release readiness | Accessibility, responsive/browser E2E, security/RLS, migration replay, lint, typecheck, builds and regression checks |

## Verification policy

A feature is only labelled **implemented** when source and the actual runtime path exist; **verified** requires the relevant automated and/or signed-in acceptance test; **live** requires independent production inspection. A successful build alone is not proof of business correctness. This Part 1 audit did not run CI because it records source architecture and known PR state without changing runtime code.
