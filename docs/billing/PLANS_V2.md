# Plivex plans v2 · staged

The release switch starts disabled. Do not enable it until every launch check below has evidence. The live Paddle catalogue is separate from the website release. Existing provider identifiers, charged amounts and payment records must stay intact.

## Source and verification

- Edit the approved catalogue in `src/lib/billing/registry.mjs`. Regenerate the unshipped seed with `node scripts/seed-plan-registry.mjs`. After deployment use a new additive migration.
- Run `npm ci`, `node scripts/seed-plan-registry.mjs --check`, `npm run test:global`, `npm run test:membership`, `npm run test:assistant`, `npm run typecheck`, `npm run lint` and `npm run build`. The global suite includes disposable PostgreSQL with synthetic accounts, both original SQL receipt definitions and all 42 checkout quotes. This does not simulate provider settlements.
- Apply 090100, 090200, 090300 and 090400 in order on a Supabase clone with each migration committed separately. Verify `select public.plivex_plans_v2_enabled()` returns false. Check that existing access, payments and history still work. Compare every deployed function changed by the migrations with the clone before promotion. Unexpected receipt or limit function bodies must halt migration.
- Deploy the matching create-paddle-transaction, paddle-webhook, create-cashfree-order, cashfree-return, cashfree-webhook and assistant-chat bundles to staging. Keep webhook signature verification and order ownership checks. Use a separate provider account and credentials there.
- Paddle keys use COUNTRY_TIER_PERIOD in uppercase. Service-only checkout reads the JSON map named `PLIVEX_PADDLE_PRICES_V2` in Supabase Vault in production and `PLIVEX_PADDLE_PRICES_V2_SANDBOX` in staging. Never copy production IDs into staging. Count 36 distinct active tax-exclusive prices per environment, verify metadata and interval, then verify currency and subtotal against the registry. No browser may read Vault. Cashfree India uses INR amounts computed on the server. UAE self-service uses US prices in USD and AED documents. UAE Enterprise and extra seats remain AED quotes.
- Verify guest and signed-in pricing, monthly and yearly on mobile, the current workspace after switching and owner-only changes. Confirm every tier, Free accountant access, 80% warnings, monthly grace through floor(110%), no grace on fixed seats, export and historical access. Replay the same receipt concurrently. One debit and one paid period must result.

## Outstanding launch gates

1. Complete server coverage for remaining legacy plan checks and all producers including scheduled Nova, PDF page counts, send paths that skip the sending state, saved views, templates and non-CSV imports. Integrate the service-only meter with stable operation IDs and reconcile failures. Verify accountant module restrictions, pack purchase, downgrade seat selection and suspension, read-only excess entities and locations, automation pause, 90-day cancellation retention and export reminders. Confirm labels with product owners for every market. UAE has a payroll module, keep it in review pending evidence. No draft rules qualify as accountant verified.
2. Collect two weeks of unit costs and margin for Nova, OCR and WhatsApp. Confirm tax display and collection with the accountant and Paddle. Update terms, refund and privacy documents. Test pricing with 5–10 customers.
3. Configure sandbox prices and run actual Paddle sandbox and Cashfree test transactions for both cycles, failure, retry, refunds, concurrent checkout, upgrade, downgrade, proration and cancellation. Existing paid accounts currently route to assisted changes. Complete provider-side changes on the existing subscription, including a single new price at the next renewal. Reconcile signed webhooks and renewal totals before enabling the release. Never open a second subscription for migration.
4. Rehearse on masked subscriber copies. Reconcile Free, Basic and Pro counts, old keys, payment history and remaining periods. Check for pending old checkouts before switching. Send approved notices to subscribers and record actual delivery time and reference in plivex_billing.notices for each affected workspace. Do not insert synthetic notices outside disposable tests.
5. After owner sign-off only, run `select plivex_billing.release_plans(true)` in a controlled transaction. Free resolves to Free, Basic to Plus and Pro to Pro immediately. Compare migration_log with subscriptions and confirm expiry dates and payment counts are unchanged. Verify existing sent links, payments, signed documents and issued PDFs. Trial is automatic once at new workspace creation.
6. For rollback stop checkout, reconcile provider changes and new orders, then run `select plivex_billing.release_plans(false)`. This restores journalled entitlement keys and versions. It cannot reverse provider changes or refund money. Never delete payment rows to bypass the reconciliation guard. Retain evidence and repeat the checks on the previous version.

## Pre-migration email for review

Subject — Your Plivex workspace plan is changing

Your workspace and records stay in place. Free stays Free, Basic becomes Plus and Pro stays Pro. New features and limits apply on the announced launch date. Your existing paid period remains valid. Your next renewal uses the new price shown in your personal renewal notice. You do not need to create another account or pay again for time you have already purchased. Contact support@plivex.in for help with your plan or cancellation.

Include the actual launch date, individual renewal date, cycle, old and new amount, currency, tax treatment and cancellation link in the approved send. Do not send until those fields and the required notice period are verified.
