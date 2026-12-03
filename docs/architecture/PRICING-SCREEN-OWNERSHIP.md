# Pricing screen ownership and AI change guide

**Owner decision:** The Dashboard paywall is Plivex's primary/canonical pricing experience. The Invoice Desk / Invoice Tax pricing modal is a separate secondary/legacy entry point. Do not confuse them or assume a fix to one fixes the other.

## The pricing surfaces

| Surface | Code owner | How it opens | Role |
| --- | --- | --- | --- |
| Canonical in-app Dashboard paywall | `src/lib/paywall.jsx` | Dashboard current-plan/Active/Renew/Free actions and Invoice Desk pricing/upgrade actions via `usePaywall().openPaywall()` | **Single source of truth for in-app plans, current plan, billing periods, and checkout** |
| Public landing-page pricing | `src/components/landing/PricingSection.jsx` | Public website pricing section | Marketing surface; not an in-app checkout modal |

The former `src/components/invoice/InvoicePricingModal.jsx` was removed. Invoice Desk no longer owns a separate plan catalogue or checkout callback.

## Required rules for AI agents

1. Identify which entry point the user means before editing pricing. Ask for a screenshot only if the entry point cannot be established.
2. If the user says Dashboard, current plan, Active/Renew, Basic/Free, or Dashboard pricing button, inspect and modify `src/lib/paywall.jsx` and its callers.
3. If the user says Invoice Desk, invoice tax, or the top icon, inspect `src/pages/Home.jsx` and verify that it delegates to `usePaywall().openPaywall()` rather than creating a second modal or checkout handler.
4. If the user asks for pricing consistency, compare the canonical in-app paywall with the public landing section, country/currency availability, monthly/yearly plans, plan IDs, provider routing and displayed features.
5. India subscriptions use Cashfree. Configured international workspace subscriptions use Paddle. UAE workspace base currency remains AED even where Paddle transaction currency is USD. Do not alter these rules without explicit owner approval.
6. The Dashboard paywall is the source of truth for primary plan selection. Do not silently make Invoice Desk pricing the canonical source.

## Consolidation result and regression rules

The Invoice Desk sidebar, top bar, mobile menu, and locked-feature upgrade action all open the canonical Dashboard paywall through the existing `PaywallProvider`. This avoids a duplicate modal, duplicate price catalogue, and duplicate provider routing.

Keep the following behavior intact when changing Invoice Desk:
- Invoice creation, tax editing, preview, save/export, and navigation remain available independently of the pricing modal.
- The canonical paywall owns current-plan display, country/currency verification, monthly/yearly selection, and India Cashfree / configured international Paddle routing. When the Invoice Desk opens the paywall, pass the invoice-resume intent so a successful upgrade can continue the existing pending PDF download; only set the session flag when checkout actually starts, and clear it if checkout startup fails. When the Invoice Desk opens the paywall, pass the invoice-resume intent so a successful upgrade can continue the existing pending PDF download; only set the session flag when checkout actually starts, and clear it if checkout startup fails.
- Do not add a second checkout callback or pricing catalogue to `src/pages/Home.jsx`.
- Tests must prove Invoice Desk pricing entry points call `openPaywall()` and do not import/render the retired modal.
- Public landing pricing remains a distinct marketing surface and should be kept consistent with the canonical plan definitions without making it a separate in-app checkout flow.
