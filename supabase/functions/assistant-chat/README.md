# assistant-chat deployed source

Supabase is configured to use `source/index.ts` as the Edge Function entrypoint.

The deployment entrypoint is synchronized with the reviewed repository implementation in the sibling `index.ts`. It imports the shared validators, routing, analytics and execution contracts from `../../_shared/*.mjs`; those central shared modules are part of the deployment source and must be deployed together.

Do not deploy the legacy local helper mirror as a substitute for the central shared modules. The deployment-source tests verify relative import resolution, SSE completion behavior, privacy-safe request metrics, and parity for the merged supplier, stock-transfer, branch, permission and approval action families.
