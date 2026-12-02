# Paddle international billing

India subscriptions use Cashfree. Non-India workspaces use Paddle Billing when their country-specific recurring Price ID is configured.

## Supabase Edge Function secrets

- `PADDLE_API_KEY`: Paddle Billing API key (server-only).
- `PADDLE_ENV`: `sandbox` until sandbox tests pass; set `production` only for live billing.
- `VITE_PADDLE_CLIENT_TOKEN`: public Paddle client-side token used only to initialize Paddle.js on the hosted payment-link page.
- `VITE_PADDLE_ENV`: must match `PADDLE_ENV` (`sandbox` or `production`).
- `APP_BASE_URL`: approved Plivex checkout domain, normally `https://plivex.in`.
- `PADDLE_WEBHOOK_SECRET`: endpoint-specific secret from the Paddle notification destination.
- `PADDLE_PRICE_ID_US_BASIC_MONTHLY`, `PADDLE_PRICE_ID_US_PRO_MONTHLY`
- `PADDLE_PRICE_ID_GB_BASIC_MONTHLY`, `PADDLE_PRICE_ID_GB_PRO_MONTHLY`
- `PADDLE_PRICE_ID_AE_BASIC_MONTHLY`, `PADDLE_PRICE_ID_AE_PRO_MONTHLY`
- `PADDLE_PRICE_ID_CA_BASIC_MONTHLY`, `PADDLE_PRICE_ID_CA_PRO_MONTHLY`
- `PADDLE_PRICE_ID_AU_BASIC_MONTHLY`, `PADDLE_PRICE_ID_AU_PRO_MONTHLY`
- `PADDLE_PRICE_ID_SG_BASIC_MONTHLY`, `PADDLE_PRICE_ID_SG_PRO_MONTHLY`

UAE subscriptions are enabled in USD because Paddle does not support AED as a transaction currency. UAE workspaces and invoices retain AED as their base currency. UAE Basic is USD 5.17/month and Pro is USD 9.53/month. Each configured Price ID must be a recurring Paddle Price in the configured subscription currency. The backend compares the Paddle transaction currency and subtotal with Plivex's configured country price before returning a checkout link.

## Checkout return and payment verification

Paddle creates the hosted checkout URL on the server. Its success URL returns to:

`https://plivex.in/payment-result?provider=paddle&payment=pending`

Paddle appends its transaction reference (`_ptxn`) to the payment-link URL. The Plivex page initializes Paddle.js only when `_ptxn` is present, allowing Paddle.js to open the hosted transaction. Its Paddle.js `successUrl` redirects back with `provider=paddle` and the transaction ID in `txnid` (without `_ptxn`), so checkout is not reopened. The return page polls the matching `subscriptions.txnid` record and displays success only after the signed `transaction.completed` webhook has activated the subscription. It never treats a browser redirect as proof of payment and provides a manual status refresh if webhook delivery is delayed.

The hosted checkout is rendered by Paddle. Paddle production checkout styles have now been aligned through Paddle's checkout-style settings: light-mode primary colour `#6D28D9`, white backgrounds, rounded controls, and sans-serif typography. The overlay primary colour is also `#6D28D9`. Logo/account identity is managed separately in Paddle account branding. Sandbox styles are separate and still need verification. The Plivex brand settings are:
- Brand/business name: **Plivex**
- Primary brand colour: **#6D28D9**
- Light appearance (not dark)
- Plivex logo/wordmark from the approved website brand assets
- Website/support details: **https://plivex.in** and **support@plivex.in**

Apply and verify the appearance separately in the Sandbox and Live Paddle environments. Do not claim the hosted checkout is branded until the dashboard preview has been checked.

## Webhook destination

`https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/paddle-webhook`

Subscribe to `transaction.completed` and `subscription.canceled`. Signature verification uses the raw request body and the endpoint-specific `PADDLE_WEBHOOK_SECRET`. Access is activated only after a verified completed transaction is applied to the subscription ledger.

## Production readiness audit (2026-12-02)

Read-only inspection of the connected Paddle production account found:
- `plivex.in` is an approved checkout domain.
- The production Paddle catalog has recurring monthly prices configured for US, GB, AE, CA, AU, and SG. UAE prices are USD 5.17 (Basic) and USD 9.53 (Pro); India remains on Cashfree.
- The default payment link is unset. The transaction function supplies its own Plivex return URL, but confirm Paddle's current checkout requirements before enabling live transactions.
- The active production notification destination is `Plivex Production Webhook`, pointing to the Supabase `paddle-webhook` function with transaction and subscription lifecycle events. Verify delivery in Paddle logs before relying on any live payment.
- The canonical `create-paddle-transaction` function must be deployed with the current shared country-price map before enabling UAE checkout.

Production price IDs and secrets are configured. Keep live checkout subject to a controlled end-to-end verification; never use an unverified browser redirect as proof of payment.

## Security and launch notes

- Paddle API keys and webhook secrets stay in Supabase Edge Function secrets; no Paddle secret belongs in frontend environment variables.
- `VITE_PADDLE_CLIENT_TOKEN` is a public client token, not an API secret. It is required by Paddle.js on the payment-link page; never expose `PADDLE_API_KEY` or `PADDLE_WEBHOOK_SECRET` to the browser.
- Sandbox and Live use separate API credentials, webhook destinations, price IDs, and domain approvals.
- Checkout remains unavailable until the API key, webhook secret, matching environment, approved checkout domain, and relevant country/plan Price IDs are configured.
