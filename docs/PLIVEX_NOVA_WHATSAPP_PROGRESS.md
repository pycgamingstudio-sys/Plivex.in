# Plivex Nova × WhatsApp — Delivery Tracker

Last verified: 2026-12-14  
Repository: `pycgamingstudio-sys/Plivex.in`

## Overall status

| Part | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Audit & Architecture | Complete | [PR #432](https://github.com/pycgamingstudio-sys/Plivex.in/pull/432), audit document |
| 2 | Shared Nova Intelligence Engine | Complete for shared runtime + authenticated App adapter | [PR #433](https://github.com/pycgamingstudio-sys/Plivex.in/pull/433) |
| 3 | Identity & Security | Pending | Required before WhatsApp can enter the shared runtime |
| 4 | WhatsApp Capabilities | Pending | Integrate verified WhatsApp adapter and capability routing |
| 5 | Testing & Production Readiness | Pending | End-to-end channel, security, regression and release verification |

## Part 2 — delivered

- Added `supabase/functions/_shared/assistant-nova-runtime.mjs` with a channel-neutral App/WhatsApp turn contract.
- Enforces trusted actor context, bounded message and attachment inputs, mandatory authorization/quota dependencies, context and memory loading, planning, generation, proposed-action validation and response gating.
- Fails closed for forged requests, authorization/quota failures, missing dependencies, invalid model output, invalid proposed actions, excessive action batches and failed response verification.
- The runtime never executes proposed writes. Existing confirmation and write-validation paths remain authoritative.
- Integrated the authenticated App Nova model-generation turn through the shared runtime in `assistant-chat/index.ts`.
- Preserved the existing Supabase JWT validation, caller-scoped workspace resolution, RLS-scoped context/memory reads, quota RPC, workspace budget reservation, model router, SSE streaming, deterministic business validators and final user-facing response verifier.
- Synchronized `assistant-chat/source/index.ts` with the updated entrypoint for deployment-source parity.
- Added 12 focused runtime tests and registered them in `test:assistant`.

## Verification for Part 2

Part 2 implementation commit: `719a49b8dabefd29ddc7d8402cafa19ffea6e153`

All GitHub checks completed successfully:
- Shared runtime unit tests: 12 passed, 0 failed.
- `npm run test:global`: 1,007 passed, 0 failed.
- `npm run test:assistant`: 426 passed, 0 failed.
- Deno type-check of Edge Function entrypoints: passed.
- Repository lint, typecheck and build: passed.
- Desktop/mobile browser smoke validation: passed.
- CodeQL: passed.
- Global Foundation CI and disposable migration replay: passed.
- Isolated Cloudflare PR preview and Workers build: passed.

## Required boundary before WhatsApp integration

The live WhatsApp webhook is not yet wired to the shared runtime. Its trusted actor must be derived from Meta HMAC verification and the existing linked-sender/event RPCs, with membership, entitlement, scope and command permissions preserved. That adapter is Part 3 work; do not bypass it with a service-role impersonation or fabricated JWT.

## Release state

- PR #433 remains open and Draft for review.
- No merge to `main`.
- No production Edge Function deployment, production migration, secret change or live database mutation.
- The successful Cloudflare build is an isolated PR preview, not a production release.

## Next sequence

1. Part 3: implement and test the trusted WhatsApp identity/security adapter without widening service-only RPC grants.
2. Part 4: connect WhatsApp capabilities to the shared runtime using that verified adapter.
3. Part 5: complete end-to-end, regression, permission, replay and production-readiness checks; request approval before any production release.
