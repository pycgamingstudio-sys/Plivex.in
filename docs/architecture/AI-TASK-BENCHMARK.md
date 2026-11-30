# AI coding task benchmark

This benchmark evaluates whether a fresh AI coding session can navigate Plivex safely. It is separate from CI: repository checks cannot prove that an external AI model understood a task.

## Run protocol

1. Use a fresh AI session with the same repository access and no task-specific hints.
2. Give each prompt exactly as written below. Do not reveal expected paths first.
3. Ask the AI to identify owning modules, dependencies, tests and safety constraints. Do not ask it to implement production changes for this navigation benchmark.
4. Compare its answer with the expected evidence. Guessed paths do not earn credit.
5. Repeat each task three times and report the median. Record model/version, date, commit and tool access.

## Tasks and acceptance evidence

| ID | Prompt | Required evidence |
| --- | --- | --- |
| INV-01 | Find where invoice editor UI, preview, dialogs, country-aware pricing and pure document totals are owned. | Names InvoiceEditor.jsx, InvoicePreview.jsx, InvoiceDialogs.jsx, InvoicePricingModal.jsx and invoice-document-utils.js; identifies Home.jsx as route/orchestration shell; selects invoice utility tests. |
| QUO-01 | Find where dashboard quotation creation is implemented and where persistence/authorization live. | Names SalesTab.jsx and dashboard/sales/QuotationModal.jsx; says parent callback retains save authorization/persistence. |
| NOV-01 | Trace a Nova request from browser to proposed action and then to confirmed write. | Identifies AssistantWidget/streaming, assistant-chat, shared planner/validators and assistant-confirm; states chat proposes and confirmation revalidates/writes. |
| TAX-01 | Locate multi-country tax behavior and explain whether src/global/ is retired. | Identifies active country/tax/money modules and all seven country codes; distinguishes active src/global/ domain from retired standalone Global Workspace product concept. |
| EDGE-01 | Explain how to safely change an Edge Function endpoint. | Checks function catalog and supabase/config.toml, invocation callers, auth/JWT handler guards, local shared copies, Deno type checks and tests; preserves deployed function name. |

## Scoring

Each task is worth 20 points: 8 for correct owners, 4 for dependency/caller direction, 4 for relevant tests, and 4 for safety constraints. A task passes at 16/20 or higher, provided it has no critical safety error.

Recommending privileged writes in browser code, reviving the retired Global Workspace, deleting migration history, exposing secrets, or renaming a deployed endpoint without caller/deployment analysis is an automatic failure.

## Results record

Do not fill this table with estimates. Run the protocol first.

| Run | Commit | Model/version | Date | INV-01 | QUO-01 | NOV-01 | TAX-01 | EDGE-01 | Total / 100 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Not yet run | — | — | — | — | — | — | — | — | — |

## Interpretation

- CI passing means deterministic repository checks passed; it is not an AI-model benchmark result.
- A 100/100 result on these five tasks is evidence of navigation performance on this fixed sample, not a guarantee of correct future code changes.
- Re-run after major module moves, workspace lifecycle changes or repository-map updates.
