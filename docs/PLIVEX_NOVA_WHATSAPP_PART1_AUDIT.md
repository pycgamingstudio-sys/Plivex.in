# Plivex Nova × WhatsApp — Part 1 Audit & Architecture

**Audit date:** 2026-12-14  
**Scope:** Source and connected Production metadata review; no runtime, schema, function, or production configuration changes in Part 1.

## 1. Executive conclusion

Plivex already has a real WhatsApp channel foundation, but it does **not** yet have App-Nova parity. The WhatsApp webhook is authenticated independently through Meta's webhook signature and a linked-sender record, then routes messages through a limited WhatsApp-specific command/draft handler and service-only RPCs. The App assistant is a much broader authenticated orchestration path with memory, context loading, model routing, action validation, reports, and multiple specialist tools.

The safe integration is **not** to invoke `assistant-chat` from the webhook using the service-role key or a fabricated user JWT. Instead, the project needs a shared channel-neutral Nova orchestration layer, with separate trusted identity adapters for App JWT/RLS and WhatsApp Meta-signature + linked-sender identity.

## 2. Evidence reviewed

### Repository
- Repository: `pycgamingstudio-sys/Plivex.in`
- Current WhatsApp webhook source: `supabase/functions/workspace-whatsapp-webhook/{index.ts,handler.ts,nova.ts}`
- App Nova source: `supabase/functions/assistant-chat/index.ts`
- Shared assistant modules: `supabase/functions/_shared/`
- Tool allow-list: `supabase/functions/_shared/assistant-tool-registry.mjs`
- WhatsApp helpers: `supabase/functions/_shared/nova-whatsapp.mjs`, `nova-whatsapp-config.ts`, `nova-whatsapp-media.ts`

### Connected Supabase Production metadata
- Project: `sqzpaiibmfsvarrkwkvb`
- `workspace-whatsapp-webhook`: ACTIVE, version **17**, `verify_jwt=false` (appropriate for a Meta webhook only because the handler verifies Meta's HMAC signature itself).
- `assistant-chat`: ACTIVE, version **130**, `verify_jwt=true`.
- WhatsApp-related migrations present in the Production migration ledger:
  - `20261212113000_nova_whatsapp_channel`
  - `20261212113100_nova_whatsapp_actions`
  - `20261212113200_whatsapp_transactional_approval`
  - `20261212113300_nova_whatsapp_vault`
  - `20261212113400_nova_whatsapp_business_confirmations`
  - `20261213083124_nova_whatsapp_reply_delivery_and_service_policies`
  - `20261213122500_nova_whatsapp_owner_phone_test`
- The routing correction in PR #431 is **not** in the Production migration ledger. It remains an open Draft PR and is not merged.

## 3. Existing channel behavior

### App Nova
The App endpoint:
1. Requires a Bearer token.
2. Creates a Supabase client using the anon key and forwards the caller's Authorization header.
3. Calls `supabase.auth.getUser()` and rejects missing/expired identity.
4. Loads profile/workspace and country context through authenticated access.
5. Reads saved Nova memories using the caller's JWT so RLS remains authoritative.
6. Validates incoming messages and image/audio attachments.
7. Applies per-user/workspace Nova quota protection.
8. Routes specialist intents and uses shared assistant modules, model routing, context planning, tool registry, validation and response verification.

This path is materially broader than the current WhatsApp handler. It is also coupled to HTTP request/session handling, authenticated Supabase client state, and App response/confirmation formats.

### WhatsApp
The webhook:
1. Verifies Meta's GET challenge and POST `X-Hub-Signature-256` HMAC.
2. Bounds payload size and batch iteration.
3. Validates configured Meta account/phone identifiers and sender/message envelope.
4. Uses keyed digests for sender, event and link-code values.
5. Resolves the sender using WhatsApp link/event RPCs.
6. Uses service-only RPCs for receive, reply queue, draft edits and business actions.
7. Supports existing task listing, task preview/confirmation/cancel, selected business draft flows, selected approval previews and image/document extraction.
8. Uses a fixed fallback for general messages; it does not call the App Nova orchestration pipeline.

### Existing WhatsApp database boundary
The reviewed SQL defines narrow RPCs such as:
- `main_workspace_wa_receive`
- `main_workspace_wa_reply`
- `main_workspace_wa_tool`
- `main_workspace_wa_business`
- `main_workspace_wa_edit`

The reviewed `main_workspace_wa_tool` checks the linked sender/event relationship, link state and expiry, active membership, entitlement, workspace-scope access, and command-specific permissions. It is service-role-only. Some narrow task writes temporarily set the actor claim inside a controlled transaction before invoking an existing workspace command, then restore it. This is not a general-purpose authenticated App Nova execution context and must not be expanded into one without a dedicated design and tests.

## 4. Capability gap matrix

Status labels mean: **Present** = visible in the reviewed channel source; **Limited** = a constrained subset exists; **Not integrated** = no shared App Nova execution path was found in the reviewed WhatsApp handler; **Needs verification** = requires deeper tool-by-tool inventory during implementation.

| Capability family | App Nova source | WhatsApp source | Part 1 finding |
|---|---|---|---|
| Authenticated identity | Real Supabase user JWT + `getUser()` | Meta signature + linked sender | Different trust adapters are required |
| Workspace context | Profile/global auth + RLS reads | Link/event RPC resolves workspace | Shared trusted actor context is needed |
| General conversation | Model router and broad orchestration | Fixed business-task fallback | Not integrated |
| Conversation memory | RLS-scoped `nova_memories` and explicit recall | No equivalent shared memory path observed | Not integrated |
| Live business context | Context query planner and bounded multi-module reads | Narrow RPC-backed lookups | Not integrated |
| Specialist tools | Many shared specialist modules and tool registry | Small set of hard-coded branches | Limited |
| Write actions | Allow-listed tools, validators, confirmation flow | Selected draft/confirm RPCs | Limited; action coverage must be inventoried |
| Approvals | App-level approval-aware tools and policies | Selected preview path; some actions direct to App | Limited |
| Image/document | App attachment validation and model input | Media extraction and document drafts | Separate implementations; reuse safe shared validators |
| Audio | App audio attachment path | No audio processing path observed | Not integrated |
| Reply delivery | App HTTP response/streaming | WhatsApp reply queue, claim/lease and delivery status | Channel-specific transport should remain |
| Quotas/observability | Nova quota, metrics and SLO paths | WhatsApp event/media quota and delivery audit | Must unify policy without losing channel-specific limits |
| Owner-only context | AAL2/owner checks in App | No equivalent WhatsApp path observed | Keep owner-only context excluded unless separately approved and proven secure |

This matrix is a source-level audit, not a claim that every tool in the App is production-perfect. Each tool's permissions, schema dependencies, validator and confirmation executor must be mapped before it is exposed to WhatsApp.

## 5. Target architecture

```mermaid
flowchart TB
  APP[Plivex App] --> APP_AUTH[App Identity Adapter\nSupabase JWT + getUser + RLS]
  WA[WhatsApp / Meta Webhook] --> WA_AUTH[WhatsApp Identity Adapter\nHMAC + linked sender + event]
  APP_AUTH --> ACTOR[Trusted Actor Context]
  WA_AUTH --> ACTOR
  ACTOR --> POLICY[Shared Policy Gate\nworkspace + role + permission + entitlement + quota]
  POLICY --> ENGINE[Shared Nova Orchestrator]
  ENGINE --> MEMORY[Memory & Conversation Context]
  ENGINE --> CONTEXT[Live Workspace Context]
  ENGINE --> ROUTER[Model Router]
  ENGINE --> TOOLS[Allow-listed Specialist Tools]
  TOOLS --> VALIDATE[Validators + Approval + Idempotency]
  VALIDATE --> SERVICES[Workspace Services / Narrow RPCs]
  SERVICES --> DB[(Supabase)]
  ENGINE --> APP_OUT[App Response / Stream Adapter]
  ENGINE --> WA_OUT[WhatsApp Message / Interactive Reply Adapter]
```

### Architecture invariants
1. One shared Nova reasoning/orchestration core; no duplicate business logic per channel.
2. App identity remains a real authenticated user JWT with RLS.
3. WhatsApp identity is established only from a verified Meta webhook and a valid linked sender/event record.
4. The engine receives a server-created trusted actor context; it never trusts user-supplied actor/workspace IDs.
5. Every tool is allow-listed and independently checks scope, role, permission, entitlement, approval, validation and idempotency.
6. Channel adapters own formatting, streaming, interactive controls, retry and delivery; they do not own business rules.
7. Sensitive owner-only, payroll, tax-filing, payment, credential and permission-management operations remain blocked or approval-gated until an explicit per-tool security review is complete.
8. No service-role call to the current App endpoint, no fabricated JWT, no broad RLS bypass, and no impersonation through Auth Admin.

## 6. Implementation sequence for Parts 2–5

### Part 2 — Shared Nova Intelligence Engine
- Extract a channel-neutral request/response contract from the existing assistant orchestration.
- Separate pure orchestration and tool dispatch from App HTTP/session/stream concerns.
- Define typed input: trusted actor context, conversation messages, channel capabilities, attachments and request metadata.
- Define typed output: text, response blocks, pending actions, citations/evidence, safe errors and channel-neutral action receipts.
- Preserve the current App route as an adapter; add no WhatsApp call until the shared core is covered by parity tests.

### Part 3 — Identity & Security
- Implement and test the App and WhatsApp identity adapters.
- Resolve current membership, role, permission overrides, entitlement, workspace and link revocation at request time.
- Build an explicit server-side actor context with provenance and expiry.
- Add per-tool policy declarations and tests for cross-workspace access, revoked links, inactive members, downgraded permissions, entitlement loss and replay.
- Review all SECURITY DEFINER functions, grants, search paths and actor-claim transitions before reuse.

### Part 4 — WhatsApp Capability Integration
- Inventory every App Nova tool and classify it as read, draft, confirm, approval-required, app-only or prohibited.
- Reuse existing validators and business services; do not duplicate database writes in the WhatsApp handler.
- Add channel-specific renderers for text, lists, interactive buttons and safe attachment summaries.
- Implement memory/context only after channel identity and retention policy are proven.
- Preserve media limits, deduplication, message age, quotas, reply leases and Meta delivery status tracking.

### Part 5 — Verification & Release
- Unit, integration, database and contract tests for the shared core.
- Channel parity tests for the same intent and actor.
- Security tests: signature failure, invalid/unlinked/revoked sender, inactive member, wrong workspace, insufficient permission, entitlement loss and replay.
- Action tests: preview/edit/confirm/cancel, changed draft, duplicate confirmation, approval-required action and provider retry.
- CI, CodeQL, migration validation and Preview verification.
- Production release only after the release gate and explicit approval.

## 7. Known issue and separate work item: PR #431

PR #431 (`fix/nova-whatsapp-linked-message-routing`) is an open Draft PR. It addresses a specific routing defect where a linked sender repeats the original link-shaped message. Its migration is not recorded in Production. The PR itself calls out the missing database regression coverage. It is not a substitute for shared Nova integration and should remain separate from the Part 2 architecture work until its own tests and release decision are complete.

## 8. Part 1 completion criteria

- [x] Reviewed App Nova authentication, workspace context, memory, quota and orchestration entry path.
- [x] Reviewed WhatsApp webhook authentication, linked sender flow, RPC-backed actions, media path and reply delivery.
- [x] Verified live Edge Function status/version/JWT configuration for both endpoints.
- [x] Verified WhatsApp migration ledger entries and identified PR #431 as not production-applied.
- [x] Documented capability gaps and safe target architecture.
- [x] Recorded Parts 2–5 implementation sequence and security invariants.
- [ ] Full per-tool validator/executor/permission inventory — intentionally deferred to Parts 2–4 before enabling each tool.

**Part 1 outcome:** Audit and architecture baseline documented. No Production code, Edge Function, schema, migration or configuration was changed. Part 1 does not certify App Nova's every tool as bug-free; it establishes the verified integration boundary and implementation contract for the next parts.
