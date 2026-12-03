# Pricing screen ownership and AI change guide

**Owner decision:** The Dashboard paywall is Plivex's primary/canonical pricing experience. The Invoice Desk / Invoice Tax pricing modal is a separate secondary/legacy entry point. Do not confuse them or assume a fix to one fixes the other.

## The three pricing surfaces

| Surface | Code owner | How it opens | Role |
| --- | --- | --- | --- |
| Main Dashboard pricing/paywall | `src/lib/paywall.jsx` | Dashboard current-plan area showing plan status such as Active, Renew, Basic or Free | **Canonical main pricing and upgrade experience** |
| Invoice Desk / Invoice Tax pricing modal | `src/components/invoice/InvoicePricingModal.jsx`, composed by `src/pages/Home.jsx` | Invoice Desk / tax-related top icon | Secondary/legacy pricing entry point; it has its own plan catalogue and callbacks |
| Public landing-page pricing | `src/components/landing/PricingSection.jsx` | Public website pricing section | Public marketing surface, not the Dashboard paywall |

## Required rules for AI agents

1. Identify which entry point the user means before editing pricing. Ask for a screenshot only if the entry point cannot be established.
2. If the user says Dashboard, current plan, Active/Renew, Basic/Free, or Dashboard pricing button, inspect and modify `src/lib/paywall.jsx` and its callers. Do not stop after changing the landing section or Invoice Desk modal.
3. If the user says Invoice Desk, invoice tax, or the top icon, inspect `src/pages/Home.jsx` and `src/components/invoice/InvoicePricingModal.jsx` and its checkout callback.
4. If the user asks for global pricing consistency, compare all three surfaces, country/currency resolution, monthly/yearly availability, plan IDs, provider routing and displayed plan features. Avoid maintaining independent conflicting catalogues.
5. India subscriptions use Cashfree. Configured international workspace subscriptions use Paddle. UAE workspace base currency remains AED even where Paddle transaction currency is USD. Do not alter these rules without explicit owner approval.
6. The Dashboard paywall is the source of truth for primary plan selection. Do not silently make Invoice Desk pricing the canonical source.

## Consolidation policy

The owner has authorized treating the Dashboard paywall as the main pricing experience. The Invoice Desk pricing modal may be retired/consolidated in a future implementation so the Invoice Desk entry point opens the same canonical pricing experience.

Do **not** simply delete `InvoicePricingModal.jsx` or remove its trigger. Before consolidation:
- Trace every import and render/callback in `src/pages/Home.jsx`.
- Confirm whether the modal is also used for invoice-specific premium features or only subscription selection.
- Reuse the canonical Dashboard paywall through a supported shared component/context/API; avoid circular imports from invoice code into the paywall provider.
- Preserve invoice creation, invoice tax editing, preview, save/export, and navigation behavior.
- Preserve current-plan display, country/currency verification, monthly/yearly selection, and India Cashfree / international Paddle routing.
- Remove duplicate plan data only after the canonical plan catalogue and all consumers are covered by focused tests.
- Add tests proving both entry points reach the same pricing behavior and that Invoice Desk workflows still work.
- Use a small PR with a rollback path; do not combine this with unrelated billing changes.

Until that consolidation PR is merged, both entry points still exist. This document records the distinction so future AI coding agents do not fix the wrong screen.
