# Supabase Edge Function instructions

Read root AGENTS.md, EDGE-FUNCTION-CATALOG.md, DEPENDENCY-MAP.md and TESTING-GUIDE.md before changing this directory.

- Each first-level `supabase/functions/<name>/index.ts` is a deployable HTTP function entrypoint. Its folder name is part of the API contract used by `supabase.functions.invoke`, webhooks, external callers and operations.
- Keep function names and entrypoint paths stable. Do not move or rename folders to make the repository look cleaner.
- Read `supabase/config.toml` before changing a handler. In particular, `verify_jwt = false` means the handler must enforce its documented HMAC, one-time token, signed-link or API-key verification itself; never turn it off as a convenience.
- Keep credentials and privileged writes server-side. Never expose service-role keys or provider secrets in browser code.
- Prefer cohesive shared modules in `_shared/`; do not copy another function's validators into a nested local `_shared/` directory.
- Preserve the Nova split: `assistant-chat` prepares context and draft actions; `assistant-confirm` re-validates actions and performs authorized writes. A chat proposal is not proof of authorization.
- Keep pure shared modules portable and covered by Node tests when possible. Run the Deno entrypoint/type-check workflow for changes imported by deployed functions.
- Files named `source/index.ts` or `deployed-vN.ts` may be deployment snapshots. Do not assume they are dead code or replace them without tracing the deployment workflow.
- Never rewrite applied SQL migrations or delete recovered migration history while reorganizing Edge Functions.
