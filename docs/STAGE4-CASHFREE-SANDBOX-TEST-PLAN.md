# Payment provider verification and release-gate plan

## Provider scope

- India workspace checkout: **Cashfree**.
- International workspace checkout: **Paddle Billing** for enabled countries with configured recurring Price IDs.
- **PayU is retired** and is not part of the current checkout path. Do not add or preserve active PayU flows as a dependency of Cashfree/Paddle.
- Historical PayU records, if any remain in production data, are audit history only. Do not mutate or delete them as part of this integration work.

## Cashfree India Sandbox lifecycle

Status: **BLOCKED until the owner supplies/activates Sandbox merchant credentials and webhook configuration.** No Live transaction is an acceptable substitute.

Required prerequisites, supplied only through approved secret-management channels:
- Cashfree Sandbox merchant account activated for Plivex.
- Sandbox App ID and Secret Key.
- Sandbox webhook signing secret and configured webhook URL.
- Confirmation that INR payments/products are enabled.
- Test customer and payment method supported by Cashfree Sandbox.

Never commit credentials, paste them into chat, print them in CI logs, or store them in fixtures.

### Execution sequence

1. Create an INR order and verify workspace ownership, amount, currency, and idempotency.
2. Confirm a new order remains pending and grants no paid entitlement.
3. Complete a Sandbox payment and verify exactly one subscription activation.
4. Accept a correctly signed webhook; reject a tampered signature without state mutation.
5. Replay duplicate and out-of-order events; assert no duplicate payment ledger entry or entitlement extension.
6. Exercise failure and cancellation; assert no paid entitlement.
7. Issue a Sandbox refund and verify refund identity, amount, linkage, and entitlement reversal.
8. Replay the refund event and assert idempotent handling.
9. Reconcile provider order/payment/refund IDs against disposable test database records.

## Paddle international Sandbox lifecycle

Required prerequisites:
- Paddle Sandbox API key and webhook endpoint secret.
- Country/plan recurring Price IDs for each enabled international country.
- Approved Sandbox checkout domain and test buyer/payment method.
- Paddle notification destination subscribed to `transaction.completed` and `subscription.canceled`.

Test transaction creation, currency/subtotal validation, signed webhook verification, duplicate delivery, subscription activation, cancellation, and return-page polling. A browser redirect alone must never grant access.

## Regression and release gate

- Keep provider routing country-based: Cashfree for India, Paddle for international enabled countries.
- Do not modify historical PayU payment rows or legacy identifiers.
- No production secret, migration, RLS policy, merchant setting, payment, refund, or deployment is changed by this test plan.
- Sandbox evidence must be captured with secrets and customer details redacted.
- Passing repository CI is not proof of live provider readiness. Production enablement requires a separate owner-approved release decision.
