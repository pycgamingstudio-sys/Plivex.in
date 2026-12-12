# Autonomous Global Tax Intelligence — official source watch

## Current implementation boundary

This first production slice performs daily official-source page change detection for the seven currently supported countries. It is evidence collection, not legal interpretation and not automatic tax publication.

- 14 official authority pages are registered: two each for India, USA, UK, UAE, Canada, Australia and Singapore.
- GitHub Actions schedules the collection once daily at 02:17 UTC and also supports a manually dispatched run.
- The scheduled workflow obtains a short-lived GitHub OIDC token. The Supabase Edge Function verifies the issuer, signature, audience, repository, main-branch ref and exact workflow identity.
- Source fetches have an 18-second timeout and a 750 KB response cap. Only hashes, HTTP status, ETag/Last-Modified and small collector metadata are stored; page bodies are not retained.
- A changed hash creates a `pending_review` candidate. A changed page is not proof that a tax rate or legal rule changed.
- The collector never edits tax rules, tax calculations, existing tax versions or historical invoice tax snapshots.

## Coverage limitations

- USA sources cover federal IRS material only. State and local sales-tax authorities are not included.
- Canada sources cover federal CRA and Department of Finance material. Provincial and territorial sources are not included.
- India source coverage is central; state-specific interpretation still needs review.
- Two URLs per country are a starter watchlist, not an exhaustive legal corpus.

## Required next stages

1. Add jurisdiction-level source registries for US states/localities and Canadian provinces/territories, plus applicable Indian state sources.
2. Parse official notices into structured candidates with document identifiers, jurisdiction, publication date and effective date.
3. Compare candidate rule values against the existing tax registry and run deterministic invoice regression calculations.
4. Build reviewer workflows, approval evidence, version history, scheduled effective dates, rollback and owner notifications.
5. Permit automatic publication only for pre-authorized, deterministic, independently verified changes. Ambiguous or legally complex changes require owner/qualified tax-professional approval.

## Operational expectations

GitHub scheduled workflows are best-effort and may start late. This is a once-daily monitor, not a real-time service-level guarantee. Unavailable sources are recorded as unavailable; they are never treated as unchanged or healthy. No additional paid provider is introduced by this workflow.
