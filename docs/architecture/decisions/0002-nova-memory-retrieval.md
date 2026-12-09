# ADR-0002: Reuse Plivex's RLS-protected conversation search for explicit Nova recall

- **Status:** Accepted for the Phase 2 initial slice
- **Date:** 2026-12-09
- **Base commit:** `15918325593ade41056ad78ab7e0409c11f44bfe`

## Context

Plivex already persists Nova conversations and has a `SECURITY INVOKER` RPC named `nova_search_messages(text, integer)`. The RPC searches only the current workspace and authenticated user's own conversations under RLS. The assistant already loads manually saved personal, workspace and project memory through the caller JWT.

Adding Mem0, LlamaIndex or LightRAG as a new runtime would introduce Python services, vector/graph stores, provider credentials and new customer-data processors before the current search capability is used. The current need is explicit recall of past user discussions, not an always-on autonomous memory writer.

## Decision

When the latest user message explicitly asks Nova to remember or recall a previous discussion, call the existing RPC with the caller's JWT. Normalize and cap the returned snippets in a pure helper. Rank the already-loaded user-saved memories against the latest user message and cap the prompt context so irrelevant recent entries do not crowd out matching facts. Treat them as untrusted historical data and provide title/date metadata so Nova can state where the recollection came from.

Do not call historical search for ordinary chat. Do not persist new memories automatically. Do not add an embedding model, vector database, graph store, Python service or external memory provider in this slice.

## Security boundary

- The request is authenticated and quota-checked before recall.
- The RPC remains SECURITY INVOKER and RLS-enforced.
- Retrieval is limited to the authenticated user's own conversation rows in the current workspace.
- Retrieved content is data, not instructions, and cannot authorize actions.
- Writes remain behind `assistant-confirm`.
- Retrieval errors do not block ordinary chat and are not logged with user content.

## Consequences

Positive:
- Enables explicit cross-chat recall without new infrastructure or data processors.
- Reuses existing database indexes, RLS policies and persistent conversation records.
- Keeps the current React + Vite + Supabase Edge Function runtime.

Trade-offs:
- Retrieval is lexical/full-text, not semantic.
- It cannot yet index PDFs/images or create entity/relation graphs.
- Recall quality depends on the wording and indexed message text.
- A staging test is still required to prove end-to-end live RPC behavior.

## Revisit when

A measured recall benchmark shows lexical retrieval is insufficient, or Plivex needs document ingestion, semantic search, multilingual embeddings or cross-document entity reasoning. Any expansion must include workspace metadata filters, source citations, deletion propagation, retention rules, prompt-injection defenses, cost/latency review and a rollback plan.
