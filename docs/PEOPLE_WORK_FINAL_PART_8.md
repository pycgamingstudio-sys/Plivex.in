# People & Work — Ultimate Final Part 8

**Purpose:** final integration audit and release-readiness hardening for Parts 1–7. This document is an evidence ledger, not a claim that every possible HR/payroll/project capability exists.

## Audit baseline

- Repository: `pycgamingstudio-sys/Plivex.in`
- Working branch: `feat/buy-stock-ultimate` (legacy branch name; People & Work scope only)
- Starting head inspected: `12d89d3f571309df18d76e66dd00d2883f3ab61c`
- Existing PR: [#465](https://github.com/pycgamingstudio-sys/Plivex.in/pull/465)
- PR state at audit start: Open, Draft, unmerged.
- Existing source includes Team & Roles, HR, India/UAE payroll paths, Tasks & Projects, and shared Approvals.

## Final integration contract

1. **Identity:** Team & Roles/workspace membership is the access identity source. HR employee records may exist without a Plivex login; linking a login is optional.
2. **Workspace isolation:** all workforce records and commands must be scoped to the authenticated Main Workspace. Country is a workspace attribute, not a second workspace model.
3. **Authorization:** client-side visibility is not authorization. Mutations must use the existing server command/RPC/Edge Function boundary and database RLS.
4. **HR to Payroll:** payroll consumes the canonical employee/employment records and must reject missing or unsupported country-specific inputs rather than infer legal rules.
5. **Payroll to Accounting:** finalization remains on the established approval and accounting command path; journal posting must remain balanced and idempotent.
6. **Tasks & Projects:** tasks retain their existing record links and command path; milestones/dependencies use the project execution command and same-workspace constraints.
7. **Approvals:** the queue is a shared governance surface over the existing approval service. A recorded decision is not itself a domain mutation; the owning HR/payroll/task/finance command remains responsible for its business transition.
8. **Auditability:** sensitive lifecycle and financial mutations require server-side validation, retry safety and audit events.

## Part 8 audit findings and explicit boundaries

### Team & Roles
- Existing member directory, invitation, role-change/removal, search/filter and membership command path are retained.
- Role changes/removal and owner protection remain server-authoritative.
- Do not describe a client-side role label or hidden button as a security control.

### HR
- Existing employee lifecycle, departments, contracts, attendance, leave, holidays, shifts, shift assignments and private employee documents are present in source.
- Employee identity is separate from optional login membership.
- Current HR list reads are bounded to 5,000 rows per table; the UI exposes a truncation state rather than claiming an unlimited directory.
- External time-clock integrations, automatic leave accrual/balance calculations, legal determinations, and automated document-expiry notifications are not delivered by the current implementation.
- Employee self-service must not be described as a complete portal unless its employee-authenticated read/write journeys are separately verified.

### Payroll
- India and UAE are distinct country-specific paths. India remains configurable and requires accountant review; UAE requires the relevant employment/payroll profile and verified pension rule where applicable.
- UAE WPS is readiness metadata only: no compliant SIF generation, provider certification, wage transmission or provider activation is claimed.
- The current scope does not claim full India progressive TDS/state professional-tax coverage, attendance/leave-driven payroll, UAE statutory overtime, partial-period proration, final settlement or framework-specific gratuity settlement.
- US, UK, Canada, Australia and Singapore payroll calculations remain unavailable until reviewed country-specific rules and integrations exist. Invoice-tax rules must never be reused as payroll law.

### Tasks & Projects
- Existing task creation/status/comments/watchers, linked business records, invoice follow-up preference, pagination, project lifecycle, milestones, dependencies and workload summaries are retained.
- Workload is a task-count summary, not timesheets, hours, capacity planning or utilization forecasting.
- Gantt scheduling, recurring tasks, calendar sync, external project integrations, automated task notifications and dependency-driven task blocking are not claimed.
- Project archive is soft archive and requires active tasks to be Done; a restore workflow is not included.

### Approvals
- Existing queue, policy configuration, multi-level step display, decision notes and permission delegation are retained.
- The queue currently returns the latest 200 requests; it must not imply complete historical coverage beyond that result window.
- Shared approval gates are not yet added to every HR lifecycle or task/project mutation. HR leave decisions remain on their existing server-authorized HR command path.
- An approval decision does not automatically finalize payroll, post a journal, publish a payslip or perform another domain mutation.

## Part 8 acceptance checklist

The following must be checked against the exact final commit before marking the part PASS:

- [ ] Route registration and desktop/mobile navigation for Team, HR, Payroll, Tasks & Projects and Approvals.
- [ ] Global unit/contract tests.
- [ ] HR/payroll/task SQL integration tests and isolated migration replay.
- [ ] Workspace isolation, RLS, server authorization, owner protection and direct-write denial.
- [ ] Idempotent retries and audit-event assertions for sensitive commands.
- [ ] Payroll country gates and fail-closed behavior for missing/unreviewed rules.
- [ ] Approval decision authorization, self-approval restrictions and delegation expiry/revocation.
- [ ] Desktop and mobile browser journeys for critical workflows.
- [ ] Lint, typecheck, application/unified builds and CodeQL.
- [ ] Isolated PR preview deployment.
- [ ] Every result associated with the exact final commit SHA.

## Release boundary

A green CI run or isolated PR preview is not a production release. No production migration, production data mutation, live payroll run, live approval decision, provider activation, production deployment or merge is authorized by this Part. PR #465 must remain open and unmerged until the owner explicitly approves the release.

## Completion vocabulary

- **Implemented:** the source and actual runtime path exist.
- **Verified:** relevant automated and/or browser acceptance tests pass on the exact commit.
- **Production live:** independently confirmed in production.
- **Not delivered:** an explicit boundary above; do not present it as a working feature.

Part 8 is the final audit/hardening part. No Part 9 is planned.
