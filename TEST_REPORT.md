# Business OS test report

## Phase 1 — Projects and tasks

### What was built

Create projects and assign tasks inside the Main Workspace. Use Board or List, add comments, watch a task, see overdue work on Home, and search the tasks your account can see. Invoice, customer, and lead details include their own task panel. The invoice follow-up rule starts off and creates one task when an enabled workspace has an invoice unpaid for at least three days past its due date. Nova can show your open or overdue tasks, or prepare a new one for you to confirm.

### Tables and code

- New tables are `workspace_projects`, `workspace_tasks`, `workspace_task_comments` and `workspace_task_watchers`.
- Two additive settings control whether the module is available and whether invoice follow-ups run.
- The Tasks pages use the existing workspace identity, Team permissions and shared audit log. The main files are `src/components/workspace/tasks/`, `src/components/workspace/WorkspaceSearch.jsx` and the migration `supabase/migrations/20261206093328_business_os_projects_tasks.sql`.
- Nova uses its existing chat and confirmation endpoints and the task allowlist. Task commands and task reads use the signed-in user's database permissions.

### Checks

| Check | Result |
| --- | --- |
| Global regression and task unit tests | 968 passed on the first Phase 1 code commit |
| Nova regression | 290 passed |
| Membership, workspace, invoice helpers, architecture and action validation | 13, 3, 7, 7 and 3 passed, respectively |
| Lint, type check, architecture checks, repository hygiene and application build | Passed |
| Disposable PostgreSQL replay and SQL tests | Passed on the first Phase 1 code commit locally and in GitHub Actions. Verified cross-role boundaries, denial across workspaces, direct-delete denial, task retries and invoice follow-up auditing. |
| Chromium browser suite | 49 passed on the first Phase 1 code commit. Two focused tests passed on follow-up commit `531bc9a6`, covering phone task creation, search and the inline customer task panel. |
| Hosted Supabase, real Gemini requests and production | UNVERIFIED |

The first Phase 1 code commit is `f7fdbe5f`. Its [database CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47634616989) and [browser CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/47634616977) are separate from production. Desktop/mobile work uses synthetic accounts and the build's fixture API.

### Open details

- Ticket task panels depend on the Phase 2 helpdesk record and its permissions.
- Branch-restricted staff need a workspace-wide grant for Phase 1 tasks. Branch-specific task access remains UNVERIFIED.
- Country-only workspaces use a default time zone for each supported country. Multi-zone workspaces need to check their desired cut-off for overdue tasks.
- Task deletion is unavailable. There is no deletion shortcut around approvals.

### Owner checklist

- [ ] Create a task on your phone, switch between Board and List, and move it to Done.
- [ ] Open an invoice, customer or lead and create a linked task from its Tasks panel.
- [ ] Assign a task to a staff member, then check it from that person's test account.
- [ ] Search for a task that account can see and confirm it cannot find someone else's private task.
- [ ] Ask Nova to draft one task, confirm it, and look for one saved task.
- [ ] Try the opt-in invoice follow-up in a test workspace with synthetic overdue invoices.
