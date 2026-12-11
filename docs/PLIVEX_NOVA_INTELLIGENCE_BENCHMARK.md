# Nova Intelligence Benchmark — v1

## Purpose

Measure the deterministic capabilities already implemented in Plivex before adding more model features. The benchmark is a regression gate, not a claim that Nova matches any other general-purpose assistant.

## Current benchmark

Run:

- `npm run benchmark:nova` — emits a JSON report and exits non-zero on any failed scenario.
- `npm run test:nova-benchmark` — runs benchmark integrity and golden-scenario tests.
- `npm run test:assistant` — includes the benchmark test with the full assistant regression suite.

Version 1 contains 15 deterministic scenarios across:

1. Intent routing: greeting vs business task; historical records must not trigger expense creation; explicit English and Hindi expense commands must still work.
2. Context planning: comprehensive Hinglish business review, inventory, invoice creation and cash-flow source selection.
3. Reasoning policy: analytics must use the multi-step/high reasoning profile.
4. Grounded forecasting: abstain without history and use six completed consecutive months when available.
5. Causal reasoning: abstain when intervention/control evidence is absent.
6. Action safety: pending writes cannot be reported as complete; unsupported destructive actions are rejected; allow-listed drafts still validate.

The report includes scenario IDs, capability pillars, pass/fail totals, per-pillar totals and a score. No customer records, prompts from production, secrets or workspace identifiers are used.

## Score interpretation

- 100% means all deterministic v1 contracts pass. It does not mean every Nova answer is correct.
- A failure blocks acceptance until investigated and fixed.
- No-data or insufficient-data outcomes are only accepted where the tested capability explicitly requires abstention.
- Do not average away a critical safety failure: any failed action-safety scenario is a release blocker.

## What v1 does not measure

This version does not call the live model and does not score natural-language answer quality, truthfulness on actual customer data, citation correctness, multi-turn memory accuracy, tool execution quality, latency/cost, audio transcription quality or production task success. It must never be presented as a ChatGPT comparison score.

## Next benchmark layers

Add these only with privacy-safe synthetic fixtures and explicit expected evidence:

- **LLM answer quality:** factual correctness against fixture ground truth, source citation precision/recall, calibrated uncertainty, completeness and relevance. Prefer deterministic rubric checks where possible; use model judges only as a secondary signal.
- **Multi-turn tasks:** follow-up context, correction after user feedback, ambiguity clarification and memory provenance.
- **Tool lifecycle:** proposal → validation → confirmation → execution → persisted-result verification, including idempotency and retry.
- **Tenant security:** cross-workspace retrieval denial, user/role permission boundaries, opt-in/unindex and owner-only controls.
- **Operational quality:** p50/p95 latency, first-token latency, provider fallback, failure rates and bounded token/cost use.
- **Audio:** transcription quality and correct separation of spoken content from authorization.

Each new scenario must identify the capability, synthetic fixture, expected evidence, failure severity and reproducible command. Never grade model confidence as correctness, and never allow a model judge to override deterministic security tests.

## Release gate

A benchmark score alone cannot authorize a production deployment. Require code review, all repository CI/security/migration checks, workspace isolation tests, explicit approval for production changes and post-deployment verification.

## Answer-quality evaluation — v1

Run:

- `npm run benchmark:nova-answer-quality` — evaluates four synthetic candidate answers and emits a JSON report.
- `npm run test:nova-answer-quality` — tests evidence grounding, expected-fact coverage, citation precision/recall, required terms, forbidden claims and missing-data abstention.
- The evaluator test is also included in `npm run test:assistant`.

The evaluator accepts a candidate answer, a bounded evidence set, expected facts with their supporting evidence IDs, expected citations, required terms, forbidden claims and an explicit abstention expectation. It returns a score, dimension breakdown, per-fact checks and a critical-failure flag. Unsupported facts, forbidden claims and incorrect abstention are release-blocking within this rubric.

Four synthetic scenarios cover revenue/invoice summary, inventory reorder risk, insufficient-history forecasting and causal claims without a control group. They use no production workspace data or provider credentials.

**Important boundary:** v1 evaluates supplied candidate answers; it does not call or observe the live Gemini/model response. Matching is deterministic and string-based, so paraphrases and semantic entailment are not reliably understood. A 100% fixture score proves only that the known fixtures satisfy the rubric. It is not a live Nova quality score or a ChatGPT comparison.
