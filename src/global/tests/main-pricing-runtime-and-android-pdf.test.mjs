import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("production build edition cannot be downgraded by a local .env value", async () => {
  const vite = await read("../../../vite.config.js");
  const backend = await read("../../api/backendClient.js");
  const html = await read("../../../index.html");
  const verifier = await read("../../../scripts/verify-build-env.mjs");
  assert.match(vite, /process\.env\.VITE_APP_EDITION \|\| env\.VITE_APP_EDITION/);
  assert.match(backend, /import\.meta\.env\.VITE_APP_EDITION === UNIFIED_EDITION_ID/);
  assert.match(html, /name="plivex-build-edition" content="%VITE_APP_EDITION%"/);
  assert.match(verifier, /content="unified"/);
});

test("the canonical in-app paywall resolves authenticated workspace country and never defaults to INR", async () => {
  const home = await read("../../pages/Home.jsx");
  const paywall = await read("../../lib/paywall.jsx");
  assert.match(home, /openPaywall: openCanonicalPaywall/);
  assert.match(home, /resumeInvoiceDownload: true/);
  assert.doesNotMatch(home, /InvoicePricingModal|PricingModal|pricingOpen/);
  assert.match(paywall, /resolveWorkspaceBillingContext\(countryCode, currencyCode\)/);
  assert.match(paywall, /select\("country_code, currency_code"\)/);
  assert.match(paywall, /Workspace country and currency could not be verified/);
  assert.match(paywall, /startPaddleCheckout/);
  assert.match(paywall, /startCashfreeCheckout/);
  assert.doesNotMatch(paywall, /countryCode = "IN", currencyCode = "INR"/);
});

test("pricing and regional invoice currency use the authenticated canonical workspace country without a second settings request", async () => {
  const home = await read("../../pages/Home.jsx");
  const loader = home.slice(home.indexOf("useEffect(() => {", home.indexOf("const [workspaceTaxProfileLoading")), home.indexOf("// Canonical workspace_settings is the only source"));
  assert.match(loader, /user\?\.country_code/);
  assert.match(loader, /user\?\.currency_code/);
  assert.match(loader, /resolveInvoiceCurrencyForWorkspace\(countryCode, currencyCode\)/);
  assert.match(loader, /setWorkspaceTaxProfileLoading\(false\)/);
  assert.match(loader, /Tax-registration details are optional/);
  assert.doesNotMatch(loader, /supabase\.from\("workspace_settings"\)/);
  assert.doesNotMatch(loader, /setWorkspaceTaxProfileLoading\(true\)/);
  assert.match(home, /activeWorkspaceCountry !== "IN" && effectiveWorkspaceTaxProfile\?\.currencyCode/);
  assert.match(home, /<InvoiceEditor invoice=\{invoiceForPreview\}/);
});

test("invoice PDF export waits for the preview and downloads a non-empty PDF blob", async () => {
  const home = await read("../../pages/Home.jsx");
  assert.match(home, /async function waitForInvoicePreview\(timeoutMs = 5000\)/);
  assert.match(home, /const source = await waitForInvoicePreview\(\)/);
  assert.match(home, /const blob = pdf\.output\("blob"\)/);
  assert.match(home, /downloadInvoicePdf\(pdf\.output\("blob"\), filename, repeat \? saved\.id : null/);
  const meter = await read("../../lib/invoicePdfDownload.js");
  assert.match(meter, /downloadPdfFile\(blob, filename\)/);
  const fileActions = await read("../../lib/pdfFileActions.js");
  assert.match(fileActions, /if \(!blob\?\.size\) throw/);
  assert.match(fileActions, /link\.download = filename/);
  assert.match(fileActions, /URL\.createObjectURL\(blob\)/);
  assert.doesNotMatch(home, /pdf\.save\(/);
  assert.doesNotMatch(home, /Preview is still loading\. Try again in a moment\./);
});

test("a verified non-India membership can switch runtime edition without trusting the legacy workspace ID", async () => {
  const auth = await read("../../lib/AuthContext.jsx");
  const backend = await read("../../api/backendClient.js");
  assert.match(auth, /existingCountry === "IN"/);
  assert.match(auth, /currentUser\?\.country_code && String\(currentUser\.country_code\)\.trim\(\)\.toUpperCase\(\) !== "IN"/);
  assert.match(auth, /verifiedGlobal: edition === "global" && Boolean\(globalUser\)/);
  assert.match(backend, /!isUnifiedBuild && edition === "global" && !verifiedGlobal/);
});


test("unified onboarding has a bounded mobile viewport and a genuinely scrollable country picker", async () => {
  const onboarding = await read("../../components/global/UnifiedWorkspaceOnboarding.jsx");
  assert.match(onboarding, /h-\[100dvh\].*overflow-y-auto/);
  assert.match(onboarding, /h-auto min-h-\[calc\(100dvh-1\.5rem\)\]/);
  assert.match(onboarding, /overflow-visible.*sm:overflow-y-auto/);
  assert.match(onboarding, /filteredCountries\.map/);
  assert.match(onboarding, /Choose your country/);
});

test("non-India invoice drafts are rebound to verified workspace base currency without changing amounts", async () => {
  const stores = await read("../../lib/stores.js");
  assert.match(stores, /const invoiceToSave = isGlobalWorkspaceInvoice &&/);
  assert.match(stores, /currency: workspaceCurrency/);
  assert.match(stores, /const sig = invoiceSignature\(invoiceToSave\)/);
  assert.match(stores, /invoice_snapshot: invoiceToSave/);
  assert.match(stores, /currency !== workspaceCurrency/);
});

test("pricing display does not depend on optional tax-registration profile requests", async () => {
  const home = await read("../../pages/Home.jsx");
  const loaderStart = home.indexOf("const countryCode = String(user?.country_code");
  const loaderEnd = home.indexOf("// Canonical workspace_settings is the only source");
  const loader = home.slice(loaderStart, loaderEnd);
  assert.match(loader, /setWorkspaceTaxProfile\(regionalProfile\)/);
  assert.match(loader, /setWorkspaceTaxProfileLoading\(false\)/);
  assert.match(loader, /workspaceRecords/);
  assert.match(loader, /Optional tax metadata never blocks pricing/);
  assert.doesNotMatch(loader, /await supabase\.from\("workspace_settings"\)/);
  assert.doesNotMatch(loader, /setWorkspaceTaxProfileLoading\(true\)/);
});

test("new invoice inserts set workspace base currency before the existing currency guard", async () => {
  const migration = await read("../../../supabase/migrations/20261119000100_set_invoice_workspace_base_currency_before_insert.sql");
  assert.match(migration, /SELECT upper\(trim\(country_code\)\), upper\(trim\(currency_code\)\)[\s\S]*?FROM public\.workspace_settings/);
  assert.match(migration, /NEW\.currency := _base_currency/);
  assert.match(migration, /IF _country_code <> 'IN' THEN\s+NEW\.is_draft := true/);
  assert.match(migration, /BEFORE INSERT ON public\.invoices/);
  assert.match(migration, /a_set_invoice_workspace_base_currency/);
});

test("every Global workspace can use its verified base currency without a paid multi-currency feature", async () => {
  const editor = await read("../../components/invoice/InvoiceEditor.jsx");
  assert.match(editor, /function InvoiceEditor\(/);
  assert.match(editor, /const baseCurrencyCode = workspaceTaxProfile\?\.currencyCode \|\| user\?\.currency_code/);
  assert.match(editor, /!canUseMultiCurrency \? <Field label=\{\x60Workspace base currency/);
  assert.match(editor, /data-testid="workspace-base-currency"/);
  assert.match(editor, /Included on every plan/);
  assert.match(editor, /canUseMultiCurrency = activeWorkspaceCountry === "IN" && canAccess\("multi_currency"\)/);
  assert.match(editor, /!isGlobalWorkspace && <button type="button" onClick=\{onLocked\}/);
  assert.match(editor, /Unlock additional currencies/);
});

test("invoice PDF usage distinguishes issuance, transport retries and separate downloads", async () => {
  const source = await read("../../lib/invoicePdfDownload.js");
  const calls = [], files = [];
  const rpc = async (name, params) => {
    assert.equal(name, "record_invoice_pdf_download");
    calls.push(params.p_request_id);
    if (calls.length === 1) return { status: 0 };
    if (calls.length === 4) return { error: { message: "PLAN_LIMIT" } };
    return { data: true };
  };
  const run = Function("supabase", "downloadPdfFile",
    source.replace(/^import .*$/gm, "").replace("export async", "async") + "\nreturn downloadInvoicePdf;"
  )({ rpc }, (_, file) => files.push(file));
  const pdf = new Blob(["%PDF-1.7"]);
  await assert.rejects(run(new Blob([]), "empty", "issued"));
  await assert.rejects(run(new Blob(["invalid"]), "invalid", "issued"));
  await run(pdf, "first", null);
  assert.equal(calls.length, 0);
  await run(pdf, "second", "issued");
  assert.equal(calls[0], calls[1]);
  await run(pdf, "third", "issued");
  assert.notEqual(calls[1], calls[2]);
  await assert.rejects(run(pdf, "blocked", "issued"), /limit reached/);
  assert.deepEqual(files, ["first", "second", "third"]);
});
