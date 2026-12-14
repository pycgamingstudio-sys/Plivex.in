# Plivex Nova WhatsApp — Part 4

## Scope delivered
- Keeps the existing Meta HMAC webhook, sender linking, short-lived identity adapter, reply lease, media extraction, task/CRM/expense draft commands, and explicit confirmation boundaries.
- Routes the remaining natural-language WhatsApp requests through the same channel-neutral `createNovaTurnRequest` / `runNovaTurn` pipeline used by App Nova.
- Adds a service-role-only, read-only task context RPC. It revalidates the linked sender, accepted event, active membership, entitlement, workspace scope and task-read permission on each request.
- Exposes only the linked user's own open personal tasks, capped at 20 rows, with open/overdue counts. It does not expose other workspace members' tasks.
- Reserves workspace Nova budget before model generation. Provider fallback follows the existing Nova model-router flags; paid Groq and OpenRouter routes remain disabled unless the existing explicit flags are enabled.
- The natural-language turn is read-only. Model-proposed writes are rejected; existing deterministic draft commands continue to use their existing server-side RPC validators and explicit WhatsApp confirmation buttons.

## Explicit limits
- Persistent WhatsApp conversation memory is not enabled in this part.
- The new natural-language context covers personal task overview only. Invoices, payments, leads and other business records remain available through existing structured WhatsApp commands where implemented, or through the Plivex app; this adapter does not guess missing data.
- No production migration, Edge Function deployment, secret change, database mutation, PR merge or main-branch update is performed.

## Verification targets
- Deno type-check for webhook handler and adapter.
- Deno tests for trusted identity and shared runtime adapter.
- Disposable migration replay including `20261214160000_nova_whatsapp_context.sql`.
- WhatsApp SQL integration tests for context scope and service-only grants.
- Global Foundation CI, CodeQL, migration validation and isolated Cloudflare PR preview.
