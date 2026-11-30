# ADR-0001: Separate HTTP transport from the compatibility API facade

- Status: Accepted
- Date: 2026-11-30
- Owners: Plivex maintainers

## Context

The React application uses a compatibility facade in `src/api/backendClient.js` to preserve the existing `db.auth`, `db.functions`, `db.entities`, and `db.integrations` call shapes while moving the backend to Supabase. The facade also contained HTTP transport responsibilities: session-token lookup, endpoint URL construction, request serialization, network error normalization, and plan-lock notifications.

Mixing transport behavior with legacy response adapters makes the boundary harder to test and increases the risk that a transport change alters unrelated screen-facing response contracts.

## Decision

Keep the compatibility facade and its public exports stable, but extract transport behavior into `src/api/transport.js` behind an injected `createApiTransport` factory. The transport receives the Supabase client, API base URL, fetch implementation, and optional plan-error callback as dependencies.

The facade remains responsible for endpoint-specific request/response adapters and existing application-facing exports. The transport owns HTTP mechanics and the shared `ApiError` type.

## Alternatives considered

- Rewrite every screen to use Supabase directly: rejected because it would create a broad compatibility migration and duplicate backend access patterns.
- Replace the facade with a new client library: rejected because it adds cost and migration risk without a demonstrated need.
- Move the entire facade at once: rejected because it combines many unrelated auth, function, entity, and upload contracts.

## Security and data implications

- The browser continues to use only the Supabase public/anon key.
- The access token is obtained from the active Supabase session and sent only as a bearer token to the configured API base.
- No service-role key, provider secret, or server-only credential is introduced.
- Error messages retain existing normalization; raw network exception details are not exposed.

## Compatibility and rollout

This is an internal refactor. The `backend`, `db`, and `ApiError` exports and endpoint adapter shapes remain available. No database schema, Supabase migration, customer data, or deployed function is changed.

## Verification

- Node contract tests cover authenticated and unauthenticated requests, URL normalization, request serialization, network failure normalization, server error metadata, plan-lock callbacks, empty response bodies, and dependency validation.
- CI runs the transport tests alongside existing build, lint, typecheck, membership, Global, and Nova suites.

## Rollback

Revert the transport extraction commit(s) and restore the previous in-file `ApiError` and `callEndpoint` implementation. No data rollback is required.
