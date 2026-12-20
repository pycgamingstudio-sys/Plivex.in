# Supabase Edge Function catalog

**Snapshot:** Integrated Part 2–5 branch, inspected 2026-12-18. Count includes first-level `supabase/functions/<name>/index.ts` files only.

There are **71 top-level function entrypoints**. A folder name is an externally visible function name used by frontend invocations, webhooks, schedules and integrations; keep it stable.

## Entry points and gateway JWT configuration

- `verify_jwt = false` is explicitly configured for eleven handlers. Each has a documented handler-level authentication contract; see comments in `supabase/config.toml` and the handler itself.
- `verify_jwt = true` is explicit for twelve handlers.
- All remaining functions have no per-function override in `supabase/config.toml`; the Supabase platform default applies. This table does not replace inspection of the deployed project configuration.

| Function | Area | Gateway JWT |
| --- | --- | --- |
| `add-client` | Sales & documents | platform default — no override |
| `agti-source-watch` | Autonomous Global Tax Intelligence | false — GitHub OIDC workflow identity verified in handler |
| `assistant-chat` | Nova | true — explicit |
| `assistant-confirm` | Nova | true — explicit |
| `cashfree-return` | Payments | false — handler verification required |
| `cashfree-webhook` | Payments | false — handler verification required |
| `carrier-webhook` | Sales & fulfilment | false — per-subscription HMAC verified in handler |
| `confirm-payment-reminder` | Utility / integration | platform default — no override |
| `create-cashfree-order` | Payments | true — explicit |
| `create-paddle-transaction` | Payments | platform default — no override |
| `create-payu-order` | Payments | platform default — no override |
| `create-phonepe-order` | Payments | platform default — no override |
| `dynamic-api` | Utility / integration | platform default — no override |
| `einvoice-webhook` | Sales & compliance | false — per-subscription HMAC verified in handler |
| `ensure-owner-role` | Team & access | platform default — no override |
| `get-access-status` | Utility / integration | platform default — no override |
| `get-team-presence` | Team & access | platform default — no override |
| `get-workspace-team` | Team & access | platform default — no override |
| `global-accounting` | Workspace & operations | true — explicit |
| `global-auth-context` | Workspace & operations | platform default — no override |
| `global-business-records` | Workspace & operations | true — explicit |
| `global-ensure-owner` | Team & access | platform default — no override |
| `global-enterprise` | Workspace & operations | true — explicit |
| `global-export` | Workspace & operations | true — explicit |
| `global-invoice-share` | Sales & documents | platform default — no override |
| `global-invoices` | Sales & documents | platform default — no override |
| `global-part4` | Workspace & operations | true — explicit |
| `global-quotations` | Sales & documents | platform default — no override |
| `global-stock-movements` | Workspace & operations | platform default — no override |
| `global-supplier-portal` | Workspace & operations | false — handler verification required |
| `global-update-profile` | Workspace & operations | platform default — no override |
| `global-update-workspace-country` | Workspace & operations | platform default — no override |
| `inventory-api-v1` | External inventory API | false — workspace-scoped API-key hash, scope and rate-limit verification in handler |
| `invoice-share` | Sales & documents | `false` — public token resolution, in-handler user auth for management |
| `list-invoices` | Sales & documents | platform default — no override |
| `manage-cashfree-subscription` | Payments | true — explicit |
| `subscription-lifecycle` | Payments | true — workspace admin, preview and confirmation |
| `manage-workspace-member` | Workspace & operations | platform default — no override |
| `nova-scheduled-runner` | Nova / scheduled reports | false — private cron secret required in handler |
| `owner-controls` | Private platform operations | true — verified owner Auth ID + AAL2 required |
| `owner-controls-ai` | Private platform operations | platform default — handler verifies owner Auth ID + AAL2; read-only AI analysis |
| `owner-controls-ingest` | Private platform operations | false — GitHub OIDC workflow identity verified in handler |
| `paddle-webhook` | Payments | platform default — no override |
| `phonepe-return` | Payments | platform default — no override |
| `phonepe-webhook` | Payments | platform default — no override |
| `ping-presence` | Team & access | platform default — no override |
| `platform-tax-publisher` | Tax | true — explicit |
| `record-invoice-payment` | Sales & documents | platform default — authenticated handler + finance-role check |
| `tax-api-integration` | Tax & compliance | true — explicit; resolves authenticated Main Workspace membership in-handler |
| `reset-workspace-country` | Workspace & operations | platform default — no override |
| `save-invoice` | Sales & documents | platform default — no override |
| `send-payment-reminder` | Utility / integration | platform default — no override |
| `send-team-invite` | Team & access | platform default — no override |
| `set-invoice-reminder` | Sales & documents | platform default — no override |
| `set-invoice-status` | Sales & documents | platform default — no override |
| `smart-function` | Utility / integration | platform default — no override |
| `sweep-crm-followups` | CRM & automation | platform default — no override |
| `sweep-invoice-reminders` | Sales & documents | platform default — no override |
| `sweep-workspace-business-insights` | Workspace & operations | false — cron secret or authenticated workspace membership required |
| `track-staff-action` | Utility / integration | platform default — no override |
| `update-invoice-client-email` | Sales & documents | platform default — no override |
| `update-workspace-locale` | Workspace & operations | platform default — no override |
| `verify-invite-code` | Team & access | platform default — no override |
| `whatsapp-webhook` | Utility / integration | platform default — no override |
| `workspace-approvals` | Workspace & operations | platform default — no override |
| `workspace-email-readiness` | Sales & documents | true — explicit; authenticated handler + finance-role check |
| `workspace-india-compliance` | Tax & compliance | platform default — no override |
| `workspace-platform` | Workspace & operations | false — handler verification required |
| `workspace-quotation-tax` | Tax & compliance | platform default — no override |
| `workspace-stage3` | Workspace & operations | false — handler verification required |
| `workspace-records` | Workspace & operations | platform default — no override |
| `workspace-supplier-portal` | Workspace & operations | false — handler verification required |
| `workspace-whatsapp-webhook` | Workspace & operations | false — handler verification required |

## Public gateway exceptions — handler verification is mandatory

| Function | Handler-level contract described in source/config |
| --- | --- |
| `cashfree-webhook` | Cashfree HMAC webhook signature. |
| `cashfree-return` | Signed opaque order ID followed by server-to-server Cashfree verification. |
| `carrier-webhook` | Per-subscription HMAC-SHA256 signature; the handler resolves a unique workspace/carrier/tracking match. |
| `einvoice-webhook` | Per-subscription HMAC-SHA256 signature; the handler verifies the configured provider record before recording a result. |
| `global-supplier-portal` | Single-use hashed public tokens for portal actions; management actions validate Supabase JWT in-handler. |
| `nova-scheduled-runner` | Private random cron secret is checked in-handler; browser JWT is not accepted as scheduler authorization. |
| `agti-source-watch` | GitHub OIDC signature, issuer, audience, repository, main ref and exact scheduled workflow identity. |
| `owner-controls-ingest` | GitHub OIDC signature, issuer, audience, repository, main ref and exact owner-health workflow identity. |
| `workspace-platform` | One-time hashes for public signing links and API-key/MCP calls; workspace actions authenticate in-handler. |
| `workspace-whatsapp-webhook` | Meta webhook HMAC signature. |
| `workspace-supplier-portal` | Single-use hashed supplier onboarding tokens; management actions authenticate in-handler. |

## Runtime artifacts that are not counted as first-level entrypoints

- `assistant-chat/source/index.ts` and `assistant-confirm/source/index.ts` are nested source copies.
- `deployed-vN.ts` files are versioned deployment snapshots.
- `verify-payu-payment/source/index.ts` is a nested source path, not a first-level `verify-payu-payment/index.ts` entrypoint in this snapshot.
- Function-local `_shared/` directories are not the canonical shared-module directory. Trace their importer before changing them.

## Ownership rule

Read root AGENTS.md and this catalog before editing a function. Read `supabase/functions/AGENTS.md` and `supabase/functions/_shared/AGENTS.md` for detailed instructions. Never change `verify_jwt`, entrypoint names, callback URLs, or public webhook verification as a side effect of file organization.
