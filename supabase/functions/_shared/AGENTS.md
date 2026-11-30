# Shared Edge Function module instructions

- Place reusable server-side contracts, validators, context builders and pure business helpers here when multiple Edge Functions need them.
- Keep modules narrowly scoped and export named functions with explicit input/output contracts.
- Validators must fail closed: reject missing IDs, malformed values, cross-workspace references and unsupported action types. Do not trust client-supplied role, workspace, country or permission.
- Keep authorization checks at the server request boundary and database/RLS boundary; a pure validator does not authorize a write.
- Prefer `.mjs` for portable helpers that can be tested with Node's built-in test runner. Use TypeScript where runtime-specific types or Deno APIs are required.
- Do not duplicate a shared module under `assistant-chat/_shared` or `assistant-confirm/_shared` without a demonstrated deployment packaging requirement and an explicit entry in DUPLICATE-REVIEW.md.
- Every extraction must preserve existing exports and behavior, add focused tests, and pass the Deno function validation workflow.
