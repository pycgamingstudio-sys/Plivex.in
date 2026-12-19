# Part 15 — Signed carrier webhook adapter

Plivex accepts a normalized carrier event at:

`POST <SUPABASE_URL>/functions/v1/carrier-webhook`

The endpoint is HMAC-SHA256 authenticated. It requires the subscription ID and signature headers:

- `x-plivex-subscription-id: <subscription UUID>`
- `x-plivex-signature: sha256=<lowercase hex HMAC-SHA256>`

The HMAC key is the one-time secret returned by `main_workspace_create_webhook_subscription` when an admin creates a `custom` subscription with event type `carrier.tracking_updated`. Store it in the carrier-side integration secret manager. Do not paste it into tickets, logs or source control.

The signed raw request body must be a JSON object with this shape:

```json
{
  "workspace_id": "workspace UUID",
  "provider_event_id": "unique carrier event ID",
  "carrier_code": "CARRIER_CODE",
  "tracking_number": "TRACKING_REFERENCE",
  "event_type": "in_transit",
  "event_at": "2026-12-18T10:30:00Z",
  "location": "Optional scan location",
  "description": "Optional carrier event description"
}
```

Supported normalized event types: `picked_up`, `in_transit`, `out_for_delivery`, `delivery_failed`, `returned_to_sender`, `delivered`.

The carrier code and tracking number must match exactly one active fulfilment in that workspace. Provider event IDs are idempotent; replaying the same event does not create a second timeline entry. A reused provider event ID with different content is rejected.

The Edge Function uses the Supabase service role only after verifying the subscription, workspace, secret and HMAC. It never accepts a client-supplied fulfilment ID as the lookup key.

## Deployment / setup

- Apply the Part 15 signed carrier webhook migration before enabling the endpoint.
- Deploy `supabase/functions/carrier-webhook` with JWT verification disabled because the endpoint authenticates with the per-subscription HMAC signature.
- Keep the Supabase service-role key only in Edge Function environment secrets.
- Create a carrier webhook subscription from the workspace UI and store the returned secret once in the carrier adapter.
- Configure the carrier or a small adapter service to send this normalized envelope.

This is a provider-neutral adapter contract, not a prebuilt connection to every carrier. Each carrier still needs its own mapping/credentials and must be configured to send the normalized envelope.
