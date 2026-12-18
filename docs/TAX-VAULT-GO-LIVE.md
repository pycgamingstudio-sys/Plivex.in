# Tax gateway release gate

**Hold production until the checks below have evidence.** Changes target the authenticated Main Workspace only. No cron or proactive refresh runs. The live project reference is `sqzpaiibmfsvarrkwkvb`. Use a different project for staging.

## Contract and boundaries

POST to `/functions/v1/tax-api-integration` with the signed-in user's Bearer token and project public key. The user must be an active owner, admin, manager or accountant in the workspace selected by their profile. The handler compares any supplied country, currency and workspace with the stored context. Only owners and admins may request `force_refresh: true`. Never put service credentials in the browser.

| Action | Input examples | Result |
| --- | --- | --- |
| rate | US `{"postalCode":"30301","effectiveDate":"2026-06-07"}`, Canada `{"postalCode":"K1A 0B1"}`, India `{"taxCode":"GST_18"}`, others `{}` | Percentage points in rate_percent. ZIP or postal results are estimates. UK and Australia support current lookups only. |
| calculate | `{"income":60000,"region":"england"}` for GB, region ON for CA. Omit region elsewhere. Optional taxYear must match the provider year. | Contractor estimate with currency, tax_year, monthly and yearly deductions and net. Never post to employee payroll. |
| validate | `{"taxId":"51824753557"}` is an intentionally invalid ABN. Use approved business IDs for positive UK and Australian live checks. | valid plus LOCAL_FORMAT_ONLY, LIVE_REGISTRY_VERIFIED or LIVE_REGISTRY_REJECTED. A local pass only covers syntax or checksum. |

Example request body
```json
{"action":"rate","country_code":"CA","currency_code":"CAD","input":{"postalCode":"K1A 0B1"}}
```

All responses carry ok, domain, country_code, data, validation_level, meta and error. Check meta.degraded before interpreting any result. HIT_FRESH reuses a prior observation. FALLBACK_STALE describes historic evidence only. The 30-day expiration applies to the observation, never to registration validity. A missing provider credential or a non-live registry response cannot produce a new verified badge. Unsupported or invalid inputs fail closed. Identity includes workspace, domain, exact income, country, normalized input, provider, applicable date, slab and options, protected by HMAC. Rotation of the service key cold-starts the cache. Avoid rotating during a quota incident.

The public.workspaces security-invoker view projects constrained workspace_settings and business_profile. is_verified indicates a currently published country rule, never taxpayer verification. Issuance separately checks transaction-specific rules. Legacy UUID vault scope is retained alongside the actual text Main Workspace ID. Prior vault rows retain their original opaque identities. A zero UUID identifies the aggregate monthly budget. UTC rollover is automatic. Monthly limits are 10,000 TaxAutomator calls, 500 Avatcado validations, 100,000 rate calls as an internal ceiling, and 10,000 rel.tax attempts. The 80% warning and per-minute guards apply before each attempt, including retries. Audit events contain no tax ID, postal input, provider body, token or income. Preflight and platform rejections before function invocation never reach the handler. Audit failure blocks a successful response.

## 1. Reproduce the checks

Use Node 24, Deno 2 and the Supabase CLI from the repository root.

```bash
npm ci
npm run test:tax-vault
npm run test:tax-api-integration
npm run test:global
npm run verify:repo-hygiene
npm run verify:ai-navigation
node scripts/verify-architecture-boundaries.mjs
node scripts/verify-migration-version-uniqueness.mjs
npm run lint
npm run typecheck
npm run build
deno check --node-modules-dir=auto supabase/functions/{tax-api-integration,save-invoice,workspace-quotation-tax}/index.ts
```

The isolated PostgreSQL test executes the original vault migrations and forward migration. It expires the observation in the test database, checks same-value and changed-value history, tests retries and no-cache failures, checks quota enforcement and attempts to mutate the audit trail. Never run fixture updates against a shared project.

## 2. Verify staging secrets and provider reachability

Set TAX_STAGING_REF to the isolated project reference. Use the Supabase CLI login or CI secret store. Keep shell tracing disabled. This check prints only missing names.

```bash
set -euo pipefail
set +x
ref="${TAX_STAGING_REF:?staging project required}"
test "$ref" != sqzpaiibmfsvarrkwkvb
supabase secrets list --project-ref "$ref" --output json | jq -e '
  [.[].name] as $names |
  (["TAXAUTOMATOR_API_KEY","TAXAUTOMATOR_PROJECT_ID","AVATCADO_API_KEY"] - $names) as $missing |
  if ($missing|length)==0 then true else error("Missing " + ($missing|join(", "))) end'
curl -fsS --max-time 5 https://rel.tax/health | jq -e '
  .status=="ok" and ((["in","us","gb","ae","ca","au","sg"] - [.countries[].code])|length)==0'
curl -fsS --max-time 5 -H 'Content-Type: application/json' -d '{"income":60000,"region":"england","incomePeriod":"yearly"}' https://rel.tax/v1/calculate/gb |
  jq -e '.country=="gb" and .currency=="GBP" and (.yearly.net|type=="number")'
```

If a key is absent, use Edge Functions → Secrets for that project. Supply the three exact names from the secure credential store. Confirm the TaxAutomator key belongs to the expected project. The [rate contract](https://taxautomator.net/openapi.json) makes project_id nullable. Missing or mismatched evidence returns PROJECT_NOT_VERIFIED. Confirm both US and Canadian results contain project_id, country, postal, state and a covering effective period. [Avatcado](https://docs.avatcado.com/openapi/public.yaml) must show live HMRC or ABR evidence. Test keys must never pass live verification. Match rel.tax tax years against [the provider](https://rel.tax/health) and require explicit review before relying on any year's assumptions.

## 3. Apply and inspect the release

Back up staging and review migration history before applying. Stop if the dry run includes unrelated pending migrations, duplicate cache keys or incompatible columns. The two December 15 vault migrations must already be present.

```bash
supabase link --project-ref "$ref"
supabase migration list --linked
supabase db push --linked --dry-run
supabase db push --linked
supabase migration list --linked
supabase functions deploy save-invoice --project-ref "$ref"
supabase functions deploy workspace-quotation-tax --project-ref "$ref"
supabase functions deploy tax-api-integration --project-ref "$ref"
supabase functions list --project-ref "$ref"
```

Deploy the consumers first because they accept the older rate envelope during transition. Keep verify_jwt enabled. Build the preview against the same staging backend. Inspect the SQL output as a database operator.

```sql
select version from supabase_migrations.schema_migrations where version in ('20261218134713','20261218135057');
select country_code,currency_code,is_verified,count(*) from public.workspaces group by 1,2,3;
select provider,month_bucket,call_count,quota_cap,soft_warn_pct from public.api_usage_monthly
where month_bucket=to_char(now() at time zone 'UTC','YYYY-MM');
select has_table_privilege('authenticated','public.api_cache_vault','select') as must_be_false,
 has_function_privilege('authenticated','public.increment_api_usage(text,text,integer)','execute') as must_be_false,
 has_table_privilege('service_role','public.audit_logs','delete') as must_be_false;
```

## 4. Authenticated seven-country smoke

Provide TAX_STAGING_PUBLIC_KEY, TAX_USER_IN, TAX_USER_US, TAX_USER_GB, TAX_USER_AE, TAX_USER_CA, TAX_USER_AU and TAX_USER_SG through the protected test runner. Each TAX_USER variable holds a fresh access token of a different authorized staging workspace. Set AU_APPROVED_ABN and GB_APPROVED_VAT to authorized registration numbers known to be active. Run `node scripts/tax-vault-smoke.mjs` on Node 24. This consumes live quota on misses, so run it deliberately. It checks 21 action combinations twice and 14 mismatched inputs. A clean run requires 21 result lines, no degraded result and every repeat HIT_FRESH.

| Workspace | Rate check | ID check | Payroll and invoice review |
| --- | --- | --- | --- |
| IN / INR | Compare selected GST slab with published component sum | Valid checksum, then change the final digit | Confirm line GST, CGST/SGST or IGST and employee payroll scope |
| US / USD | ZIP 30301 and state GA | EIN syntax | Require city, county, nexus, product and collection confirmations |
| GB / GBP | Current VAT | Live HMRC | Pick England or Scotland and confirm no India payroll text |
| AE / AED | Reviewed 5% standard VAT | TRN syntax | Confirm UAE payroll, never use subscription currency |
| CA / CAD | K1A 0B1 and ON | BN and RT suffix | Compare combined result with reviewed provincial components |
| AU / AUD | Current GST | Live ABR and failing checksum | Confirm the invalid ABN uses zero quota |
| SG / SGD | Reviewed 9% standard GST | GST format | Verify SGD and no India employee rules |

In Tax Summary, Invoice Desk and Payroll, check mobile and desktop, loading feedback, badge text and dates. Changing workspace or destination must clear the displayed lookup. Compare a taxable draft, preview, issued invoice and quotation with the reviewed calculation. Verify no-tax and special-category paths remain independent. Confirm an inactive member cannot call the gateway and an accountant cannot force refresh. Use two concurrent identical cold requests and verify only one outbound reservation. Test a provider outage on staging only. A cached lookup must visibly degrade and be unusable as verified evidence. Without an observation it must return a structured error. Inspect only safe fields.

```sql
select domain,country_code,provider,hit_count,value_changed,unchanged_refresh_count,
 previous_hash=payload_hash as same_value, expires_at-last_verified_at as ttl
from public.api_cache_vault where main_workspace_id is not null order by last_accessed_at desc limit 50;
select domain,country_code,source_type,cache_status,degraded,metadata,latency_ms,quota_remaining
from public.audit_logs order by created_at desc limit 100;
```

## 5. Sign-off and rollback

- [ ] Engineering records the reviewed commit, green CI run, migration version, function versions, deployment time and rollback revision.
- [ ] Operations verifies secret names on the target, reconciles any earlier provider usage with remaining monthly budgets and verifies redaction in logs. Keep IDs and credentials out of screenshots and PR comments.
- [ ] QA records the seven-country output, negative authorization checks, idempotent hits, quota, stale and outage checks, and browser results.
- [ ] The tax reviewer confirms published sources, effective periods, country coverage, contractor-year labels and destination evidence.
- [ ] After release approval, repeat secret-name checks, dry run, migration, consumer and gateway deploys for the explicit production project. Release the matching frontend last. Inspect audit and error counts before signing off.

If a gate fails, hold release. For a deployed regression restore the prior frontend, gateway and consumers from the recorded revision. Pause affected lookups if compatibility or quota accounting is uncertain. Keep the additive schema, budget history and immutable audit events. Use a reviewed corrective migration for database changes.

## December 18 release evidence

The Supabase migration ledger assigned 20261218134713 to the vault and 20261218135057 to the restricted rule projection. Deploy both before updating the consumers. The production Data API rejects direct global schema queries with PGRST106. The service-only tax_gateway_rules projection keeps that schema private.

The provider check used fixed examples in a separate release-check-487 cache scope. All seven rate paths and all seven contractor paths returned fresh data and then HIT_FRESH. Avatcado returned an ABR match and a negative HMRC result for the documentation examples. These tests did not exercise signed-in customer sessions. The initial TaxAutomator responses identified a Free Sandbox credential and required an origin. The Plivex origin and matching project ID were verified for both postal examples. Treat postal results as reference estimates. Check production entitlement with the provider before relying on sustained traffic. No subscription change was made.
