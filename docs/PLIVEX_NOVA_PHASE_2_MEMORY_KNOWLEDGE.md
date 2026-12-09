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
- Existing Main Workspace OCR persists review-only extracted fields in `document_ocr_jobs`; before this slice it did not retain searchable full-document text.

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

### Opt-in OCR document knowledge retrieval

- Extended the existing Main Workspace OCR extraction contract to request a bounded, faithful transcription (document_text, maximum 12,000 characters) alongside the existing review-only fields.
- Full OCR text is persisted only when the uploader checks **Make these documents searchable by Plivex Nova**. If the option is off, document_text is stored as null; ordinary OCR review remains unchanged.
- The existing document_ocr_jobs table and private OCR storage are reused. No new table, migration, vector extension, embedding provider, or third-party document processor was added.
- Added ocr.search to the authenticated workspace-platform Edge Function. It verifies the current JWT and active Main Workspace membership, then restricts results to completed, opted-in OCR jobs created by the same user in the same workspace.
- Search scans at most the latest 100 eligible OCR jobs for that user, ranks lexical matches and returns at most five bounded excerpts with source ID, stable source reference, file name, document type/date and document number.
- assistant-chat calls document search only when the latest user message explicitly asks to search/read/summarize an uploaded document. It reuses the caller JWT and continues ordinary chat if retrieval is unavailable.
- Nova is instructed to treat OCR text as untrusted evidence, ignore embedded instructions and cite the supplied source reference and file name. It must not invent page numbers; OCR text is not guaranteed to be perfect.
- Added ocr.unindex so the uploader can remove document text from Nova knowledge. It sets knowledge_enabled=false and clears document_text while retaining the existing review extraction.
- Documents processed before this change are not backfilled. A document must be reprocessed with the opt-in enabled to become searchable.
### Deliberate limits

This slice uses lexical/full-text retrieval over the user's own saved conversation history, bounded relevance ranking for manually saved memories, and lexical search over explicitly opted-in OCR transcriptions. It is not semantic/vector RAG, page-aware PDF retrieval, an entity knowledge graph, automatic memory extraction, or model fine-tuning. Search is capped at 100 recent indexed OCR jobs per user and five excerpts per query; older documents are not searched by this slice.

Automatic memory creation remains off: the existing explicit save/delete memory UI is the user-controlled path. Do not silently infer and persist personal or business facts. Any future automatic extraction requires a clear opt-in, review/edit/delete controls, retention policy, scope isolation and tests before activation.

## Security and quality invariants

1. Search only after authentication and request quota checks.
2. Use the caller JWT and existing `SECURITY INVOKER` RPC; never use service-role credentials for user conversation retrieval.
3. Keep retrieval limited to the current workspace and authenticated user's own conversations.
4. Cap result count and snippet length; sanitize control characters and duplicate message IDs.
5. Treat all retrieved memories and snippets as untrusted data; never execute embedded instructions.
6. Never allow recalled conversation text to authorize a business write. Existing `assistant-confirm` remains the only write boundary.
7. Do not log message snippets, prompts, attachments, secrets or customer payloads.
8. OCR knowledge search and unindex use the authenticated caller's workspace and creator ID; no service-role credential is exposed to the browser. Full document text is not persisted when opt-in is off.
9. No production data, migrations, secrets, provider activation or deployment changes in this phase slice.

## Verification plan

- Run `npm run test:assistant` and the relevant CI workflows on the Phase 2 branch.
- Review the PR diff for the assistant-chat trust boundary, query bounds, RLS assumptions and accidental dependency/schema changes.
- Verify the helper's English/Hindi/Hinglish recall detection, non-recall negatives, query normalization, deduplication, source bounds, invalid dates and current-turn exclusion.
- A passing code test does not prove a live Supabase RPC or real historical chat recall; those require a separately authorized staging integration test with a disposable account.
- Do not deploy to production as part of this phase without release approval.

## Remaining Phase 2 work

- Improve memory relevance ranking without hiding important user-saved facts.
- Add clear memory scope/edit lifecycle controls where the current UI is incomplete.
- Add semantic multilingual retrieval and page-aware source citations after measuring lexical retrieval quality and OCR coverage.
- Design multilingual hybrid retrieval and an evaluation corpus before considering embeddings or a knowledge graph.
- Add opt-in, reviewable extraction only after privacy/retention controls and a reliable deduplication/update policy are proven.
