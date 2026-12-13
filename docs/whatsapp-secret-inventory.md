# Plivex secret name comparison

This inventory compares repository references with the owner’s reported names. Hosted values and presence are UNVERIFIED. Supabase injects its own runtime settings. The browser variables are public configuration.

| Owner entry | Code and configuration |
| --- | --- |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | Exact matches. The owner reported the permanent access token was being added. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` and `WHATSAPP_MESSAGING_ACCOUNT_ID` | Both aliases are accepted. They identify the same WABA when set to the same value. |
| `GROQ_API_KEY` | Exact match. |
| Cashfree client ID | Uses `CASHFREE_CLIENT_ID` with `CASHFREE_APP_ID` as a compatibility fallback. The secret key reference is `CASHFREE_SECRET_KEY`. |
| Gemini, Resend, Brevo | Exact code names are `GEMINI_API_KEY`, `RESEND_API_KEY` and `BREVO_API_KEY`. Email sender names and addresses are listed below. |
| Google OAuth | App calls Supabase Auth with the Google provider. Google OAuth credentials are configured in Supabase Auth. |
| Paddle | Existing key, webhook and country/plan price references stay in place. |

New optional setting `NOVA_WHATSAPP_ENABLED=true` enables the channel. The default is disabled. This is a control flag. No additional secret credential is required by the new code. Hosted secret inventory was not queried on the feature branch. The webhook handler for the isolated integration is `/functions/v1/workspace-whatsapp-webhook`.

## Edge environment references

- `ALLOW_DRAFT_TAX_RULES`
- `APP_BASE_URL`
- `BREVO_API_KEY`
- `BREVO_FROM_EMAIL`
- `BREVO_FROM_NAME`
- `CASHFREE_APP_ID`
- `CASHFREE_CLIENT_ID`
- `CASHFREE_ENV`
- `CASHFREE_SECRET_KEY`
- `GEMINI_API_KEY`
- `GEMINI_BUSINESS_MODEL`
- `GEMINI_OCR_MODEL`
- `GROQ_API_KEY`
- `MAIL_FROM`
- `MAIL_FROM_NAME`
- `MARKETING_REVIEWED_CHANNELS`
- `MARKETING_SCHEDULER_SECRET`
- `MARKETING_SENDER_ADDRESS`
- `MARKETING_SENDER_WORKSPACE`
- `NOVA_ENABLE_GROQ`
- `NOVA_ENABLE_OPENROUTER_ZDR_COMPATIBLE`
- `NOVA_WHATSAPP_ENABLED`
- `NOVA_WHATSAPP_WORKSPACE`
- `OPENROUTER_API_KEY`
- `PADDLE_API_KEY`
- `PADDLE_ENV`
- `PADDLE_PRICE_ID_<COUNTRY>_<PLAN>`
- `PADDLE_WEBHOOK_SECRET`
- `PAYU_ENV`
- `PAYU_MERCHANT_KEY`
- `PAYU_MERCHANT_SALT`
- `PHONEPE_CLIENT_ID`
- `PHONEPE_CLIENT_SECRET`
- `PHONEPE_ENV`
- `PHONEPE_MERCHANT_ID`
- `PHONEPE_WEBHOOK_PASSWORD`
- `PHONEPE_WEBHOOK_USERNAME`
- `PLIVEX_APP_URL`
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `SHOPIFY_API_SECRET`
- `SIGNING_AUDIT_SALT`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_URL`
- `TEST_JWT_SECRET`
- `TEST_SUPABASE_URL`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_APP_SECRET`
- `WHATSAPP_BUSINESS_ACCOUNT_ID`
- `WHATSAPP_GRAPH_VERSION`
- `WHATSAPP_MESSAGING_ACCOUNT_ID`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_VERIFY_TOKEN`

`TEST_JWT_SECRET` and `TEST_SUPABASE_URL` are test-only references. The Paddle price pattern uses ISO country and the plan key. `NOVA_WHATSAPP_WORKSPACE` was referenced by the legacy single-workspace task path.

## Other repository environment references

- Browser configuration uses `VITE_API_BASE_URL`, `VITE_APP_EDITION`, `VITE_PADDLE_CLIENT_TOKEN`, `VITE_PADDLE_ENV`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_URL` and `VITE_WORKSPACE_SSO_ENABLED`.
- GitHub workflows reference `BACKUP_ENCRYPTION_KEY`, `CLOUDFLARE_API_TOKEN`, `GITHUB_TOKEN` and `SUPABASE_DB_URL`.
- Local banking scripts reference `PLIVEX_SETU_SANDBOX_ACCESS_TOKEN`, `PLIVEX_SETU_SANDBOX_PRODUCT_ID` and `PLIVEX_SETU_SANDBOX_VUA`.
