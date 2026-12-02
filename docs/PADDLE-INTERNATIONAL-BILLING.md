# Paddle international billing

India subscriptions use Cashfree. Non-India workspaces use Paddle Billing when their country-specific recurring Price ID is configured.

## Supabase Edge Function secrets

- `PADDLE_API_KEY`: Paddle Billing API key (server-only).
- `PADDLE_ENV`: `sandbox` until sandbox tests pass; set `production` only for live billing.
- `APP_BASE_URL`: approved Plivex checkout domain, normally `https://plivex.in`.
- `PADDLE_WEBHOOK_SECRET`: endpoint-specific secret from the Paddle notification destination.
- `PADDLE_PRICE_ID_US_BASIC_MONTHLY`, `PADDLE_PRICE_ID_US_PRO_MONTHLY`
- `PADDLE_PRICE_ID_GB_BASIC_MONTHLY`, `PADDLE_PRICE_ID_GB_PRO_MONTHLY`
- `PADDLE_PRICE_ID_CA_BASIC_MONTHLY`, `PADDLE_PRICE_ID_CA_PRO_MONTHLY`
- `PADDLE_PRICE_ID_AU_BASIC_MONTHLY`, `PADDLE_PRICE_ID_AU_PRO_MONTHLY`
- `PADDLE_PRICE_ID_SG_BASIC_MONTHLY`, `PADDLE_PRICE_ID_SG_PRO_MONTHLY`

AE is intentionally payment-disabled in the current country billing config. Enable it only after the AED plan and provider setup have been reviewed. Each configured Price ID must be a recurring Paddle Price in that country's Workspace currency. The backend compares the Paddle transaction currency and subtotal with Plivex's configured country price before returning a checkout link.

## Checkout return and payment verification

Paddle creates the hosted checkout URL on the server. Its success URL returns to:

`https://plivex.in/payment-result?provider=paddle&payment=pending`

Paddle appends its transaction reference (`_ptxn`) to the return URL. The Plivex return page polls the matching `subscriptions.txnid` record and displays success only after the signed `transaction.completed` webhook has activated the subscription. It does not reopen checkout or treat a browser redirect as proof of payment. The page provides a manual status refresh if webhook delivery is delayed.

The hosted checkout is rendered by Paddle, so its checkout branding is configured in the Paddle Dashboard, not by CSS in Plivex. Match the Plivex website using:
- Brand/business name: **Plivex**
- Primary brand colour: **#6D28D9**
- Light appearance (not dark)
- Plivex logo/wordmark from the approved website brand assets
- Website/support details: **https://plivex.in** and **support@plivex.in**

Apply and verify the appearance separately in the Sandbox and Live Paddle environments. Do not claim the hosted checkout is branded until the dashboard preview has been checked.

## Webhook destination

`https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/paddle-webhook`

Subscribe to `transaction.completed` and `subscription.canceled`. Signature verification uses the raw request body and the endpoint-specific `PADDLE_WEBHOOK_SECRET`. Access is activated only after a verified completed transaction is applied to the subscription ledger.

## Security and launch notes

- Paddle API keys and webhook secrets stay in Supabase Edge Function secrets; no Paddle secret belongs in frontend environment variables.
- No `VITE_PADDLE_CLIENT_TOKEN` is required for the current server-created hosted checkout flow.
- Sandbox and Live use separate API credentials, webhook destinations, price IDs, and domain approvals.
- Checkout remains unavailable until the API key, webhook secret, matching environment, approved checkout domain, and relevant country/plan Price IDs are configured.
