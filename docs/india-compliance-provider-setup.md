# India compliance provider setup (Stage 1)

## Current implementation boundary

Plivex now contains workspace-scoped records and a Main Workspace workbench for:
- TDS deduction records, server-calculated in integer paise, with financial-year/quarter tagging and challan/status tracking.
- IRN e-invoice payload preparation with seller/buyer GSTIN checks and per-line HSN/SAC + UQC validation.
- E-way bill payload preparation with GSTIN, dispatch/delivery address and transport-detail validation.
- Invoice-level discounts are allocated across lines with an exact final-line remainder; taxable values and GST are calculated in integer paise, preserving zero-rated line items and rejecting unsupported decimal precision or unreconciled totals.
- Provider setup metadata that stores only a Supabase secret-name reference. No credential values are stored in PostgreSQL or browser code.

This is **not** a live GSTN/IRP connection. No IRN is generated, no e-way bill is generated, and no GST/TDS return is filed by these workflows. Records remain in draft/ready/manual states until a real provider adapter is connected and verified.

## What the workspace owner must provide

1. Choose an eligible GST Suvidha Provider (GSP) / Invoice Registration Portal (IRP) provider that offers API access for e-invoice and e-way bill in the required environment.
2. Obtain the provider's sandbox documentation, API base URL, authentication method, client/account identifier, test credentials and webhook/signature requirements.
3. Confirm the provider's production onboarding requirements and pricing before enabling any paid plan. Plivex will not purchase or activate a paid provider.
4. Create the required Supabase Edge Function secrets in the project's server-side secrets manager. Use provider-specific names such as `PLIVEX_GST_IRP_SECRET`; do not place secret values in the app, GitHub, SQL migrations, or chat.
5. In the Plivex compliance workbench, save the provider name, environment and matching secret-name reference. This only records setup metadata; it does not mark the provider as verified.
6. Supply the provider's documented sandbox contract and test account access through the approved secure setup process. The adapter can then be implemented and sandbox-tested.
7. Only after sandbox tests pass, request explicit authorization before enabling production credentials or production submissions.

## Tests required before a provider can be marked verified

- Authentication, token refresh and secret rotation.
- GSTIN/IRN request schema and all mandatory invoice fields.
- Duplicate/idempotent requests and provider timeout/retry behaviour.
- Provider response signature verification and webhook replay protection.
- IRN, acknowledgement number/date, signed invoice and signed QR persistence.
- E-way bill generation, validity, cancellation and extension flows.
- Rate limiting, audit trail, workspace isolation and failure recovery.
- Sandbox evidence for each supported document type.

## TDS boundary

The current TDS module records manually selected section/rate inputs and calculates the amount using integer minor units. It does not determine statutory applicability/rates, create Form 26Q/24Q/27Q filings, deposit challans, or connect to TRACES/OLTAS. Those require separately validated tax logic and authorized filing access.

## Security rule

Only secret *names/references* may be saved in Plivex configuration. Secret values must remain in Supabase Edge Function Secrets. Never expose service-role keys or provider credentials to the frontend.

## Zero-cost India workflows in PR #260

- **Banking:** upload a bank-issued CSV or a selectable-text PDF with Date, Description, Debit and Credit columns in Main Workspace → Bank accounting. PDF imports require the source opening and closing balances and retain the original file in the private statement bucket. Review invalid rows, duplicates and suggested matches before confirming. The Setu runner below checks the same parser with sandbox transactions and leaves customer accounts and live reconciliation untouched.
- **GST returns:** prepare the GSTR-1 review CSV, cross-check it, and enter the relevant data in the [GST Returns Offline Tool](https://tutorial.gst.gov.in/downloads/invoiceuploadofflineutility.pdf). The CSV and existing draft JSON are Plivex review files. Import GST Portal GSTR-2B JSON for regular B2B invoices and review other sections in the portal. Compare output liability and eligible ITC for the selected GSTR-3B period with portal values before filing.
- **TDS:** choose the Act based on salary payment date or the earlier applicable credit or payment date for most other deductions, record the accountant-confirmed section, table serial, form and rate, and export the quarter review CSV. Use the [latest Protean RPU/FVU](https://www.protean-tinpan.com/) to prepare and validate the official filing package. Use Form 26AS for taxpayer-side credit checks. The Plivex CSV is an accountant handoff, with amounts in paise and rates in basis points.

### Setu sandbox bank feed

Register in [Setu Bridge](https://bridge.setu.co/) and create an Account Aggregator Data sandbox product using the [Setu quickstart](https://docs.setu.co/data/account-aggregator/quickstart). Generate a sandbox bearer token using the authentication request in the Setu Postman collection from Bridge. In a secure development shell set `PLIVEX_SETU_SANDBOX_ACCESS_TOKEN`, `PLIVEX_SETU_SANDBOX_PRODUCT_ID` and `PLIVEX_SETU_SANDBOX_VUA` from the approved sandbox setup. Use Setu's mock FIP.

```sh
node scripts/preview-setu-sandbox.mjs consent FROM_YYYY-MM-DD TO_YYYY-MM-DD
node scripts/preview-setu-sandbox.mjs session CONSENT_ID FROM_YYYY-MM-DD TO_YYYY-MM-DD
node scripts/preview-setu-sandbox.mjs preview SESSION_ID
```

Complete the consent in Setu's sandbox URL before creating a session. A pending or rejected consent creates no session. After a fetch timeout, read the same session ID. The preview returns counts per account and never adds balances or transactions to a workspace. Keep the live provider disabled until regulated FIU onboarding and consent requirements are met.

### IRIS IRP core sandbox

Register as an API integrator through [IRIS IRP](https://einvoice6.gst.gov.in/content/e-invoice-apis-for-solution-providers/). The runner uses the [IRIS sandbox Core API](https://developer.irisirp.com/) with sandbox taxpayer authorization. Load `PLIVEX_IRIS_SANDBOX_CLIENT_ID`, `PLIVEX_IRIS_SANDBOX_CLIENT_SECRET`, `PLIVEX_IRIS_SANDBOX_GSTIN`, `PLIVEX_IRIS_SANDBOX_USERNAME` and `PLIVEX_IRIS_SANDBOX_PASSWORD` from the secure sandbox setup. Set `PLIVEX_IRIS_SANDBOX_PUBLIC_KEY_FILE` to the local file with the [sandbox core encryption public key](https://einvoice6.gst.gov.in/content/public-keys/).

```sh
node scripts/preview-iris-sandbox.mjs invoice /path/to/iris-schema-test-invoice.json
node scripts/preview-iris-sandbox.mjs invoice-eway /path/to/iris-schema-test-invoice-with-transport.json
node scripts/preview-iris-sandbox.mjs lookup DOC_NUMBER DD/MM/YYYY
```

Use two distinct sandbox invoice numbers for the first two commands. The files must use the IRIS schema and sandbox GSTIN provided for testing. Internal Plivex payload downloads are review files. After an ambiguous submission, look up the same document in IRIS before resending. Verify the sandbox acknowledgement and e-way bill number in IRIS. Standalone e-way bill preparation uses the [government bulk tool](https://docs.ewaybillgst.gov.in/html/faq_new.html). Keep production generation disabled until provider approval, configuration and acceptance tests are complete.

The sandbox tools use environment variables on the operator's development machine. Any future hosted integration must use Supabase Edge Function Secrets. A fixture test does not establish provider access.

## GSTR-3B credit allocation preview

The worksheet download shows a deterministic allocation of matched period credit against ordinary outward GST. The preview follows [CBIC Circular 98/17/2019-GST](https://gstcouncil.gov.in/node/4817) and the [GST Portal GSTR-3B payment guidance](https://tutorial.gst.gov.in/userguide/returns/Create_and_Submit_GSTR3B.htm). It uses surplus IGST credit for uncovered local tax before using local credits. Review opening credit, reversals, reverse charge, other cash-only amounts and portal balances before filing.

## QRMP calendar

Select a month in the quarter, enter the GSTIN and confirm its filing frequency in the portal. The workspace shows standard quarterly GSTR-1 and GSTR-3B dates and the first two months' optional IFF and conditional PMT-06 dates. Use the portal to confirm extensions before filing. [GST Portal QRMP advisory](https://tutorial.gst.gov.in/offlineutilities/returns/QRMP_Advisory.pdf)
