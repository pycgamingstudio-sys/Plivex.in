# Part 17 — Signed e-invoice provider callback

Endpoint:

`POST <SUPABASE_URL>/functions/v1/einvoice-webhook`

Authentication headers:

- `x-plivex-subscription-id: <subscription UUID>`
- `x-plivex-signature: sha256=<lowercase hex HMAC-SHA256>`

Create a `custom` workspace webhook subscription for `einvoice.provider_result` in the Sales workspace UI. The generated secret is returned once and stored in Supabase Vault. Keep the one-time copy in the provider adapter's secret manager.

The signed raw body must contain:

- `workspace_id`, `record_id`, `provider_code`, `provider_event_id`
- `status`: `submitted`, `acknowledged`, `rejected` or `failed`
- optional `provider_submission_id`, `response_metadata`, `validation_errors`
- optional `signed_archive_path`, `content_sha256`, `irn`, `acknowledgement_number`, `acknowledgement_date`, `signed_invoice`, `signed_qr_code`

Acknowledged results require IRN, acknowledgement number and acknowledgement date. The provider code must match the configured provider on the workspace's e-invoice record. Event IDs are idempotent; replay with altered payload is rejected.

This callback records a verified provider result; it does not itself submit an invoice to a government network. A provider-specific adapter still needs to build the country's required document, call that provider's API, upload signed artifacts to the configured storage, and post the normalized callback. Tax Engine outputs remain read-only.
