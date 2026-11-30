# ADR-0002: Isolate the Supabase authentication compatibility adapter

- Status: Accepted
- Date: 2026-11-30
- Owners: Plivex maintainers

## Context

The compatibility facade combined authentication and profile lifecycle behavior with endpoint routing, response adaptation, and HTTP transport. Authentication behavior includes regional workspace identity resolution, Global auth-context routing, signup metadata, profile updates, and session handling. These responsibilities have different security and testing requirements from ordinary API calls.

## Decision

Move the existing auth adapter into `src/api/auth-adapter.js` as `createAuthAdapter({ supabase, getAppEdition })`. Keep the existing facade's `backend.auth` and `db.auth` surface unchanged.

The adapter continues to:
- Resolve regional country, locale, currency, and workspace configuration from `workspace_settings`, not user-editable or stale profile country fields.
- Route Global identity reads and profile changes through the existing trusted Edge Function endpoints.
- Allow profile updates only for the explicitly supported user-editable fields; role, workspace identity, and trial controls remain server-controlled.
- Preserve existing signup, login, reset, and logout behavior.

## Alternatives considered

- Replace all screen calls with direct Supabase Auth usage: rejected as a broad compatibility migration.
- Keep auth in the transport module: rejected because identity and profile lifecycle are not HTTP transport concerns.
- Rewrite the auth flows while extracting them: rejected; this decision is an isolation refactor, not a behavior redesign.

## Security and data implications

No new authorization source is introduced. Regional identity continues to come from canonical workspace settings. Global operations continue through their existing server-side Edge Functions. The client-side profile update allowlist remains explicit. No service-role credentials are introduced.

## Compatibility and rollout

The facade continues to export the same `backend` and `db` objects. No database schema, migration, production data, or deployed function changes are required.

## Verification

Contract tests cover regional workspace identity precedence, missing sessions, Global auth-context routing, rejection of server-controlled profile fields, and Global profile update routing. CI runs these tests alongside the extracted transport tests and the full application checks.

## Rollback

Revert the auth adapter extraction and restore the existing `authError` helper and `auth` object inside `src/api/backendClient.js`. No data rollback is required.
