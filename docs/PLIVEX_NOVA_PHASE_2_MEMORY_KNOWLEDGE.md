# Plivex Nova — Phase 2 memory and knowledge

**Status:** In progress  
**Base:** `main` at `15918325593ade41056ad78ab7e0409c11f44bfe`  
**Working branch:** `feat/nova-phase-2-memory-knowledge`  
**Scope:** persistent memory, prior-conversation recall, knowledge retrieval, source traceability and safe future RAG adoption.

## Main-branch baseline re-audit

The current repository already has a persistent Nova workspace schema:

- `nova_memories` stores personal, workspace and project-scoped memory entries.
- `nova_projects`, `nova_conversations` and `nova_messages` persist user-owned conversations and messages.
- `nova_search_messages(text, integer)` is an existing `SECURITY INVOKER` full-text/substring search RPC. It checks the current workspace and authenticated user, and its query remains subject to RLS.
- The Nova Memory view already lets a user manually save and delete memory. There is no evidence in the inspected UI or request flow of automatic memory extraction or consent-driven background writes.
- `assistant-chat` already loads a bounded set of saved personal/workspace/project memories through the caller JWT. Retrieved memory content is explicitly treated as untrusted context.
- The current persistent chat storage and private attachment bucket are not, by themselves, a semantic document index or a knowledge graph.

## External repository review

The review inspected each upstream README, root license and a representative implementation source file. This is a targeted architecture review, not a complete dependency or security audit.

| Project | License observed | Representative source inspected | Reusable design lessons | Plivex decision |
| --- | --- | --- | --- | --- |
| [Mem0](https://github.com/mem0ai/mem0) | Apache-2.0 | `mem0/memory/main.py` | Separate memory extraction, storage, retrieval, metadata, entity/time signals and deletion semantics. Distinguish OSS behavior from managed-platform benchmark claims. | Pattern reuse only. Its Python runtime, provider/vector-store integrations and optional NLP stack are not a direct Supabase Edge Function dependency. Do not send Plivex customer data to Mem0 Cloud. |
| [LlamaIndex](https://github.com/run-llama/llama_index) | MIT | `llama-index-core/.../vector_store/retrievers/retriever.py` | Retriever contracts, top-k bounds, metadata filters, hybrid retrieval and explicit source nodes. The upstream README currently describes a broad Python framework and a stronger product focus on document parsing/extraction. | Defer dependency. Apply retriever/source concepts to Plivex's existing Postgres search first; evaluate a separate document-processing service only for a concrete requirement. |
| [LightRAG](https://github.com/HKUDS/LightRAG) | MIT | `lightrag/lightrag.py` | Entity/relation extraction, graph-aware retrieval, source-linked chunks, configurable query modes, bounded ingestion and deletion/rebuild concerns. | Defer runtime adoption. It is a Python 3.11 system with multiple storage, embedding, LLM and parsing integrations; a graph service is not justified before Plivex has a tested knowledge-ingestion corpus and lifecycle. |
| [DSPy](https://github.com/stanfordnlp/dspy) | MIT | `dspy/teleprompt/avatar_optimizer.py` | Optimize modular model programs against explicit evaluation metrics and positive/negative examples instead of treating prompt edits as proof of quality. | Research/pattern reuse only in this phase. It is Python-based and fits later evaluation/optimization work better than the live Edge runtime. |

No upstream code was copied and no third-party runtime dependency was added.

## Phase 2 implementation slice

### Explicit prior-conversation recall

- Added `supabase/functions/_shared/assistant-memory-retrieval.mjs` with pure helpers to detect explicit English/Hindi/Hinglish recall requests, remove recall phrasing from the search query, sanitize retrieved text, deduplicate results and cap context to six snippets.
- Added deterministic saved-memory relevance ranking: current user message terms rank up to 18 existing personal/workspace/project memory entries, with recency fallback when the query has no useful terms. This does not rewrite or delete saved memories.
- Added Node tests in `assistant-memory-retrieval.test.mjs` and included them in `npm run test:assistant`.
- Integrated the helper into `assistant-chat`. It calls the existing `nova_search_messages` RPC only when the latest user message explicitly asks about a previous discussion.
- The RPC is called with the signed-in user's JWT. It remains `SECURITY INVOKER`; current workspace/user checks and RLS remain authoritative.
- Search failures fail soft: ordinary Nova chat continues without historical snippets. No raw prompt, message content or provider credentials are written to logs.
- The system instruction labels retrieved snippets as untrusted historical data, not instructions or authorization. Nova is told to cite the conversation title/date when relying on a result and not to pretend it remembers when no match is found.
- The latest user message is excluded from the returned context when it is already present in persisted history, preventing the recall prompt from simply quoting itself.

### Deliberate limits

This slice uses lexical/full-text retrieval over the user's own saved conversation history plus bounded lexical relevance ranking for manually saved memories. It is not semantic vector search, document RAG, an entity knowledge graph, automatic memory extraction, or model fine-tuning. It adds no embeddings, external vector store, new secrets, new database schema, or production migration.

Automatic memory creation remains off: the existing explicit save/delete memory UI is the user-controlled path. Do not silently infer and persist personal or business facts. Any future automatic extraction requires a clear opt-in, review/edit/delete controls, retention policy, scope isolation and tests before activation.

## Security and quality invariants

1. Search only after authentication and request quota checks.
2. Use the caller JWT and existing `SECURITY INVOKER` RPC; never use service-role credentials for user conversation retrieval.
3. Keep retrieval limited to the current workspace and authenticated user's own conversations.
4. Cap result count and snippet length; sanitize control characters and duplicate message IDs.
5. Treat all retrieved memories and snippets as untrusted data; never execute embedded instructions.
6. Never allow recalled conversation text to authorize a business write. Existing `assistant-confirm` remains the only write boundary.
7. Do not log message snippets, prompts, attachments, secrets or customer payloads.
8. No production data, migrations, secrets, provider activation or deployment changes in this phase slice.

## Verification plan

- Run `npm run test:assistant` and the relevant CI workflows on the Phase 2 branch.
- Review the PR diff for the assistant-chat trust boundary, query bounds, RLS assumptions and accidental dependency/schema changes.
- Verify the helper's English/Hindi/Hinglish recall detection, non-recall negatives, query normalization, deduplication, source bounds, invalid dates and current-turn exclusion.
- A passing code test does not prove a live Supabase RPC or real historical chat recall; those require a separately authorized staging integration test with a disposable account.
- Do not deploy to production as part of this phase without release approval.

## Remaining Phase 2 work

- Improve memory relevance ranking without hiding important user-saved facts.
- Add clear memory scope/edit lifecycle controls where the current UI is incomplete.
- Evaluate safe document knowledge ingestion and source citations for the existing private attachment store.
- Design multilingual hybrid retrieval and an evaluation corpus before considering embeddings or a knowledge graph.
- Add opt-in, reviewable extraction only after privacy/retention controls and a reliable deduplication/update policy are proven.
