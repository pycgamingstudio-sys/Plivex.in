# Plivex Controls setup (owner-only)

This PR does not change production secrets, apply migrations, or deploy Edge Functions. Complete these steps only when approving production rollout.

## Required one-time setup

1. Apply `supabase/migrations/20261205072444_owner_controls_evidence_store.sql` after reviewing it. It creates an isolated `owner_controls` schema and does not alter customer/workspace tables.
2. In Supabase Edge Function secrets, set:
   - `OWNER_AUTH_USER_ID`: the immutable Supabase Auth user UUID for the Platform Owner account.
   - `OWNER_CONTROLS_INGEST_TOKEN`: a newly generated high-entropy random token.
3. In GitHub repository Settings → Secrets and variables → Actions, add repository secret `OWNER_CONTROLS_INGEST_TOKEN` with the same token. Never put it in source code, frontend variables, issues, or chat.
4. Deploy Edge Functions `owner-controls` and `owner-controls-ingest`. The ingest function has gateway JWT verification disabled because it authenticates only with the dedicated shared secret; it must never be exposed to browser clients.
5. Sign in to the Platform Owner account and open `/controls`. The owner-only screen will guide first-time TOTP enrollment with a QR code, or challenge an already-enrolled authenticator. Scan the QR in an authenticator app, enter the six-digit code, and continue only after Supabase confirms AAL2.

Supabase supplies `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Do not copy it into GitHub, the browser, or application build variables.

## What becomes active

- After the migration and both functions are deployed, the owner dashboard reads the latest persisted public HTTP scan and open incidents.
- After the GitHub Actions secret is added and the scheduled workflow is active on the default branch, each scheduled scan is sent to the private ingest function.
- The ingest endpoint accepts only the nine allowlisted public routes, validates timestamps and schema, and writes through a restricted database RPC.
- Failed public routes create or update an incident; a later passing check resolves its active incident.
- Audit events record accepted scan ingestion.

## Explicit coverage limits

The public HTTP scanner does not verify authenticated customer workflows, invoices, tax calculations, payments, subscriptions, database tenant isolation, Nova AI, or UI button behavior. Those modules remain Untested until dedicated safe test environments and collectors are available. AI remains diagnostic-only; human review is required for every repair.


## Private Controls AI

The separate Controls AI endpoint is `owner-controls-ai`. It is not the workspace Nova assistant:
- It has its own endpoint, system instructions and stateless request flow.
- It accepts only the Platform Owner identity with an AAL2 session.
- It receives redacted department summaries, incident summaries, AGTI source-review evidence and diagnostic summaries; it does not load workspace chat history, Nova memory, customer rows, or raw logs.
- It does not persist chat messages or write to production systems.
- It cannot publish tax changes, edit code, change configuration, or deploy. Those actions remain separate reviewed owner-approved workflows.

The endpoint uses the existing `GEMINI_API_KEY` provider secret and the low-cost Gemini Flash Lite model. If a separately managed provider credential is desired, set `OWNER_CONTROLS_GEMINI_API_KEY`; this dedicated secret takes precedence. No new paid provider is enabled.
