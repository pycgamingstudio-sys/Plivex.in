# Plivex Payments & Subscriptions

## Provider routing

- **India workspaces (IN): Cashfree only.**
- **International workspaces (US, GB, AE, CA, AU, SG): Paddle Billing**, only where the country is enabled and the recurring Price ID is configured.
- PayU is retired from the current checkout path. Do not add new PayU checkout, webhook, or subscription logic.
- UAE workspaces keep AED as their invoice/workspace base currency; Paddle subscriptions are charged in USD because AED is not a supported Paddle transaction currency.
- The workspace's saved country and currency determine provider routing. Client-supplied country, price, and currency are never trusted.

## Pricing source of truth

Country subscription pricing is defined in `src/global/billing/pricing.js`; UAE invoice/workspace base currency remains AED while its Paddle subscription currency is USD. Provider-side prices are independently checked against this server-side configuration. Amounts are stored in `subscriptions.amount_minor_units`. `subscriptions.amount_major` is the exact decimal major-unit snapshot; legacy `amount` and `amount_paise` columns remain for historical India compatibility.

| Country | Currency | Basic / month | Pro / month |
|---|---|---:|---:|
| India | INR | 199 | 249 |
| United States | USD | 5.99 | 9.99 |
| United Kingdom | GBP | 4.99 | 8.99 |
| UAE | USD | 5.17 | 9.53 |
| Canada | CAD | 7.99 | 12.99 |
| Australia | AUD | 7.99 | 14.99 |
| Singapore | SGD | 6.99 | 12.99 |

India yearly prices remain INR 999 (Basic) and INR 1,599 (Pro). International yearly checkout is not enabled in the current implementation.

## Cashfree — India

- Cashfree order creation is restricted to India workspaces and INR.
- The server derives the plan, amount, currency, workspace, and customer identity; the browser cannot set the payable amount.
- Orders are persisted before provider calls with a unique order/idempotency reference.
- Webhook signatures are HMAC-verified; the return handler independently fetches order and payment state.
- Both activation paths use the service-role-only `apply_cashfree_subscription_payment` RPC to validate provider order/payment IDs, amount, currency, and one-time activation.
- Pending/failed events do not grant paid access. Refunds use the refund event handler and an atomic database RPC.
- Cashfree recurring mandates/automatic renewals are not enabled by this implementation. Renewals are customer-initiated.
- Required server secrets: `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV`.

## Paddle — International

- Paddle checkout is created server-side from the configured recurring Price ID for the selected workspace country and plan.
- The server verifies the returned transaction currency and subtotal against Plivex pricing before returning the hosted checkout URL.
- The return page polls the local subscription record. A browser redirect or checkout-completed event alone never activates a subscription.
- Only a verified `transaction.completed` webhook can apply the Paddle payment through `apply_paddle_subscription_payment`.
- Paddle cancellation events sync cancellation state to the matching Paddle subscription only.
- Required server secrets: `PADDLE_API_KEY`, `PADDLE_ENV`, `PADDLE_WEBHOOK_SECRET`, and country/plan-specific `PADDLE_PRICE_ID_*` values.
- Paddle production checkout styles have been aligned with Plivex: light-mode primary colour `#6D28D9`, white backgrounds, rounded controls, and sans-serif typography. The overlay primary colour is also `#6D28D9`. Logo/account identity is managed separately in Paddle's account branding. Sandbox styling must be configured and verified separately.

## Release and operational boundaries

- Never put payment secrets or Supabase service-role keys in frontend variables or source control.
- No live Supabase migration, Edge Function deployment, provider setting, production deployment, payment, or refund is performed by a Git commit.
- Sandbox transaction, webhook replay, cancellation, and refund tests must pass before enabling production billing.
- Tax/VAT/GST jurisdiction logic and FX conversion are outside this payment integration scope.
