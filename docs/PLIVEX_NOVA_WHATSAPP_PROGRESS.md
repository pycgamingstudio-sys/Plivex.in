# Plivex Nova × WhatsApp — Delivery Tracker

Last verified: 2026-12-14  
Repository: `pycgamingstudio-sys/Plivex.in`

## Overall status

| Part | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Audit & Architecture | Verified; Draft PR | [PR #432](https://github.com/pycgamingstudio-sys/Plivex.in/pull/432) |
| 2 | Shared Nova Intelligence Engine | Verified; Draft PR | [PR #433](https://github.com/pycgamingstudio-sys/Plivex.in/pull/433) |
| 3 | Identity & Security | Verified; Draft PR | [PR #434](https://github.com/pycgamingstudio-sys/Plivex.in/pull/434) |
| 4 | WhatsApp Capabilities | Verified; Draft PR | [PR #435](https://github.com/pycgamingstudio-sys/Plivex.in/pull/435) |
| 5 | Testing & Production Readiness | Automated checks and audit complete; production release blocked | [Part 5 readiness report](PLIVEX_NOVA_WHATSAPP_PART5_RELEASE_READINESS.md) |

## Part 2 — shared runtime

- Added `supabase/functions/_shared/assistant-nova-runtime.mjs` with a channel-neutral App/WhatsApp turn contract.
- Enforces trusted actor context, bounded messages and attachments, authorization, quota, context and memory loading, planning, generation, proposed-action validation and response gating.
- Fails closed for forged requests, authorization/quota failures, missing dependencies, invalid model output, invalid proposed actions, excessive action batches and failed response verification.
- The runtime does not execute proposed writes.
- Integrated the authenticated App Nova model-generation turn while preserving JWT validation, RLS-scoped context/memory reads, quota and budget checks, model routing, SSE streaming, deterministic action validation and write confirmation.
- Added 12 focused runtime tests.

## Part 3 — identity and security

- Added the service-role-only `main_workspace_wa_identity` RPC and strict identity adapter.
- Revalidates recent Meta-verified accepted event, linked sender, active membership, entitlement, workspace scope and link expiry/revocation.
- Adds tests for valid identity, malformed IDs, forged/stale context and denial/failure.
- No fabricated JWT, service-role impersonation or broad permission grant.

## Part 4 — WhatsApp capabilities

- Routes remaining natural-language requests through the shared Nova runtime.
- Adds service-role-only read-only task context with current identity, event, membership, entitlement, scope and task permission checks.
- Exposes only the linked user's own personal open tasks, capped at 20 rows plus open/overdue counts.
- Reserves workspace Nova budget before generation.
- Rejects model-proposed writes. Existing structured draft/confirmation flows remain separately validated.
- Persistent WhatsApp memory and natural-language invoice/payment/lead Q&A are not enabled.

## Part 5 — verified checks

Latest Part 4 commit: `f85c961355591cb9a60c8c26020b4329fad08c5f`.

All five workflows completed successfully:

- [CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/49324676428)
- [Migration validation](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/49324676671)
- [Global Foundation CI](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/49324676422)
- [CodeQL](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/49324676552)
- [Isolated Cloudflare PR preview](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/49324676479)

The workflow includes Deno type-check/tests for the WhatsApp handler, identity adapter and turn adapter; disposable PostgreSQL migration replay; and `supabase/tests/nova-whatsapp.integration.sql`.

## Release boundary

- PRs #432–#435 remain Open/Draft and unmerged.
- Production currently has `workspace-whatsapp-webhook` version 17 and `assistant-chat` version 130.
- The Part 3 migration `20261214150000_nova_whatsapp_identity_adapter.sql` and Part 4 migration `20261214160000_nova_whatsapp_context.sql` are not in the Production migration ledger; their RPCs are not present in Production.
- PR #431, the separate linked-message routing correction, also remains Open/Draft.
- Live Meta/WhatsApp provider smoke test remains pending.
- Supabase's project-wide warning report includes one Leaked Password Protection Disabled finding and 161 SECURITY DEFINER execution warnings; these require separate triage.

**Final:** Part 5 automated verification and audit are complete. Overall Production release is **NOT READY** until the documented blockers are resolved and explicit release approval is received. No Production migration, function deployment, secret change, or PR merge was performed.
