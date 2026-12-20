# Subscription changes and renewal

This change requires Plans v2. Release the database and handlers together in an isolated project first. A local test pass does not demonstrate actual mandate approval, provider settlement or webhook delivery.

## Customer flow

Open Pricing → Manage subscription as workspace owner or admin. Check the paid-through date, renewal setting, amount due today and recurring price before confirming. Only one matching, active v2 self-service subscription is eligible. Manual grants, overlapping records, unlinked old prices, Enterprise contracts and changes between month and year require review. Keep all paid dates. Never manufacture a mandate from a transaction ID.

- Paddle uses an existing automatic subscription. Preview and confirm obtain provider quotes. Upgrades request immediate proration and require a completed transaction. Downgrades change the next recurring price without an immediate charge. Stop requests cancellation at period end.
- Cashfree starts with a paid order. Enable renewal separately using the customer's approval session at least five days before expiry. A refundable ₹1 authorization does not extend access. Upgrade charges the price difference multiplied by remaining time divided by full term, rounded once in paise. If the mandate ceiling is too low, stop renewal, pay the upgrade and approve a new mandate. A downgrade needs active renewal.
- Verified settlement extends the period once. An early settlement keeps the original tier accessible until the paid boundary. An unpaid period cannot grant additional access. Cancellation preserves paid access. No cron or browser callback charges the customer.

## Release rehearsal

1. Use a separate Supabase project with the v2 migrations and checkout configuration from PLANS_V2.md. Inspect pending migrations before applying 20261220160000_subscription_lifecycle.sql. Check that only service_role can execute the transition and lookup RPCs among API roles.
2. Set PADDLE_ENV and CASHFREE_ENV to sandbox, configure sandbox PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET, CASHFREE_CLIENT_ID and CASHFREE_SECRET_KEY in Edge secrets. Store sandbox price IDs in Vault as PLIVEX_PADDLE_PRICES_V2_SANDBOX. Confirm subscriptions and plan management are enabled. Use a permitted origin. Never copy production API keys or mandates to staging.
3. Deploy cashfree-webhook, paddle-webhook, manage-cashfree-subscription and subscription-lifecycle with the repository config. Publish the matching client to staging. Configure signed callbacks at the project's /functions/v1/cashfree-webhook and /functions/v1/paddle-webhook. Include Cashfree order payments, mandate status changes, SUBSCRIPTION_PAYMENT_SUCCESS and SUBSCRIPTION_PAYMENT_FAILED. Include Paddle transaction.completed, transaction.payment_failed, subscription.canceled, subscription.paused, subscription.resumed and subscription.past_due. Keep existing refund handling.
4. Run node --test supabase/tests/plans-v2.test.mjs, npm run test:global, npm run test:membership, npm run test:assistant, npm run typecheck, npm run lint and npm run build. Run Deno check on all three billing entrypoints.
5. In each market test monthly and yearly purchases. Verify IN uses INR, AE uses USD for subscriptions only. Check provider references, amount, currency, next charge date and effective tier. In India verify approval, abandonment, rejection and cap handling. In Paddle compare preview with final invoice including tax and credits.
6. Test Plus → Pro → Business, downgrade at renewal, stop after scheduling, failed stop, early renewal, failed renewal and recovery. Replay signed events, reorder deliveries and double-click confirm. Verify one settlement and payment log per payment, one open instruction at most and no duplicate subscription. Reject stale quotes, mismatched amounts, unsigned events and cross-workspace changes. Record redacted evidence before release.
7. Repeat deployment with production configuration only after rehearsal. Retain all receipts and existing IDs. Monitor pending changes, gateway failures and payment discrepancies.

## Recovery

Use Refresh billing for a pending Cashfree authorization or order. For an ambiguous provider write, inspect plivex_billing.changes and settlements against the exact provider reference before retrying. Replay the signed event after correcting configuration. For a confirmed rejected request with no settlement or provider change, reconcile via the service-only failed transition. Never retry an uncertain debit or unlock a paid order by hand. For rollback withdraw the client controls and disable new mutation requests first. Keep settlement handlers and ledgers running for obligations already accepted. Reconcile active provider instructions before reverting any handler. A database rollback alone cannot cancel a mandate.
