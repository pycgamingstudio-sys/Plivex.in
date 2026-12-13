# Plivex Business OS plan

Work starts from PR #260 commit `75f62137` on `feature/business-os`. The Main Workspace is the only application. Verification uses disposable databases, synthetic accounts, and branch CI. Production, prices, checkout identifiers, and issued tax records are outside the change scope.

| Phase | Reuse and implementation | Main risk and acceptance |
| --- | --- | --- |
| 1. Projects and tasks | Workspace settings and members, Team permissions, audit events, dashboard cards and record routes. Add projects, tasks, comments and watchers. | Test private assignments, linked-record access, duplicate retries, overdue counts, and board/list on phones. Ticket links become available with Helpdesk. |
| 2. Helpdesk | Customer and invoice records, existing outbox, customer portal and signed integration endpoints. Add tickets, messages, tags and canned replies. | Keep public intake and private notes separate. Verify customer isolation and SLA clock. Unconnected email/WhatsApp stays pending. |
| 3. Contracts | Document Vault, existing document-signature primitives, approval requests, expiring links and PDF tools. | Sign immutable document versions. Verify certificate, expiry and replay. Legal validity needs country review. |
| 4. Deep CRM | Extend existing leads, activities, stages and CRM screens with pipelines, scoring, assignment and reports. | Preserve current IDs and stage behavior. Test concurrent assignment and weighted forecast totals. |
| 5. Marketing | Customer records, integration registry, approvals and event outbox. Add consent, audiences, campaigns, templates and delivery events. | Test unsubscribe, caps, approvals, retries and invoice attribution with synthetic recipients. Regional rules need review. |
| 6. HR and payroll | Team identities, approval snapshots, Books journal posting, secure documents. Keep employee and salary data separately scoped. | Test self-only payslips, HR approvals, pay-run idempotency and ledger totals. India draft rules need accountant review. Other markets remain inactive. |
| 7. Data import | Existing review-first bank import, CSV parsers, private uploads and idempotency. | Preview each row and preserve source evidence. Limit rollback to changes that still match the batch. |
| 8. Automation builder | Extend workspace automation, event outbox and run history. Route prior hooks through the same engine. | Test duplicate triggers, loop prevention, pause, caps and approval-gated actions. |
| 9. Nova upgrade | Existing planner, tool registry, assistant chat/confirm and usage controls. | Test tool arguments, workspace permissions, confirmation, budgets and WhatsApp identity binding with fixtures. |
| 10. Owner brief and alerts | Existing operational insights, Home, alerts and event delivery. | Explain each signal, link its source records, scope by permission and deduplicate sends. |
| 11. Financial intelligence | Books journals, cash flow, inventory valuations and chart of accounts. | Reconcile reports, claims and depreciation to source journals with documented formulas. |
| 12. Portals | Reuse customer/supplier portal grants and private storage. | Test ticket, contract, invoice and procurement access between different customers, suppliers and workspaces. |
| 13. Integrations | Reuse API keys, signed webhooks, queue health and provider registry. | Verify scopes, consent, rotation and retries. Provider tests without credentials remain pending. |
| 14. Multi-entity | Reuse branch/entity scope and candidate consolidation, rates and journal mappings. | Verify subsidiary balances, eliminations and translation adjustments against source ledgers. |
| 15. Enterprise security | Supabase Auth, current role/permission checks, audit viewer and backup verification. | Preserve existing sign-in. Verify MFA/session behavior and isolated restore before any release. Hosted settings remain unverified in the branch. |
| 16. Mobile and templates | Existing mobile layouts, onboarding and industry presets. Add offline work for approved low-risk records. | Test device reconnect, conflicts, draft isolation and time to first invoice. |

Phase gates include unit, database and browser coverage, a full regression run, and a report entry. Approval snapshots bind actions to the data reviewed. Retry keys prevent duplicate effects. New tables have workspace policies and retained history. When an integration, rule set, or hosted path cannot be exercised, record it as UNVERIFIED. Stop the sequence if a phase cannot pass its required gates.


## Approved navigation and later phase decisions

Use the Dashboard menu for the new Workspace screens, with Sales and CRM section links, HR under Team, imports under Settings, and Finance and Connected Apps under Tools. Public recipient links keep their direct routes. Reuse the party portal identities, permission-checked APIs and ledger readers. Supplier orders require an approved onboarding profile plus a currently verified email. Audit readers require both Team audit permission and full-workspace scope. The offline worker stores a generic reconnect page and lets the server handle retries after reconnect. No historical table or record conversion is required.
