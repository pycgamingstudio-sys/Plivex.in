import { useRef, useState } from "react";
import { supabase } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";

const idNames = {
  IN: "GSTIN",
  GB: "VAT number",
  AU: "ABN",
  AE: "TRN",
  CA: "BN or GST/HST number",
  SG: "GST registration number",
  US: "EIN or TIN",
};
const field = "min-h-10 w-full rounded-lg border bg-background px-3 text-sm";
const button =
  "min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60";

export default function TaxLookup({ invoice, setInvoice, payroll = false }) {
  const { user } = useAuth();
  const country = user?.country_code;
  if (!idNames[country] || !user?.workspace_id || !user.currency_code)
    return null;
  if (
    invoice &&
    (country !== invoice.workspaceCountryCode ||
      user.currency_code !== invoice.workspaceCurrencyCode)
  )
    return null;
  return (
    <Lookup
      key={[
        user.workspace_id,
        country,
        user.currency_code,
        invoice?.issueDate,
        invoice?.taxRate,
        invoice?.globalTax?.destinationJurisdiction?.postalCode,
        invoice?.globalTax?.destinationJurisdiction?.state,
        invoice?.globalTax?.destinationJurisdiction?.province,
        invoice?.globalTax?.taxTreatment,
      ].join("|")}
      {...{ user, country, invoice, setInvoice, payroll }}
    />
  );
}
function Lookup({ user, country, invoice, setInvoice, payroll }) {
  const [action, choose] = useState(payroll ? "calculate" : "rate");
  const [value, edit] = useState(""),
    [region, setRegion] = useState("");
  const [result, show] = useState(null),
    [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const postal = ["US", "CA"].includes(country);
  const destination = invoice?.globalTax?.destinationJurisdiction;
  const currency = user.currency_code;
  const isRate = action === "rate",
    isId = action === "validate";
  const needsRegion = action === "calculate" && ["GB", "CA"].includes(country);
  const slab = invoice ? "GST_" + invoice.taxRate : value;
  const lookup = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    show(null);
    try {
      const input = isId
        ? { taxId: value }
        : isRate
          ? {
              postalCode: invoice ? destination?.postalCode : value,
              effectiveDate: invoice?.issueDate,
              taxCode: country === "IN" ? slab : undefined,
            }
          : { income: value, region };
      const { data, error } = await supabase.functions.invoke(
        "tax-api-integration",
        {
          body: {
            action,
            workspace_id: user.workspace_id,
            country_code: country,
            currency_code: currency,
            input,
          },
        },
      );
      if (error) {
        const failed = await error.context?.json?.();
        show({ error: failed?.error || "LOOKUP_UNAVAILABLE" });
        return;
      }
      if (
        !data?.ok ||
        data.country_code !== country ||
        !data.meta ||
        data.domain !==
          { rate: "rate", calculate: "calculation", validate: "validation" }[
            action
          ]
      )
        throw new Error();
      show(data);
    } catch {
      show({ error: "LOOKUP_UNAVAILABLE" });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const output = result?.data,
    meta = result?.meta;
  const mismatch =
    output?.state_code &&
    invoice &&
    output.state_code !==
      (country === "CA" ? destination?.province : destination?.state);
  const rateBps = Math.round(output?.rate_percent * 100);
  const applicable =
    invoice &&
    isRate &&
    !mismatch &&
    !meta?.degraded &&
    Date.parse(meta?.expires_at) > Date.now() &&
    country !== "IN" &&
    rateBps > 0 &&
    Math.abs(rateBps - output?.rate_percent * 100) < 1e-7 &&
    invoice.globalTax?.taxMode === "taxable" &&
    ["standard", "standard-rated", undefined].includes(
      invoice.globalTax?.taxTreatment,
    );
  const apply = () => {
    if (!applicable || Date.parse(meta.expires_at) <= Date.now()) return;
    setInvoice((old) => ({
      ...old,
      globalTax: {
        ...old.globalTax,
        countryCode: country,
        mode: "manual",
        taxDetailsConfirmed: false,
        components: [
          { id: "reviewed-rate", name: meta.provider + " reference", rateBps },
        ],
      },
    }));
  };
  return (
    <details className="my-3 rounded-xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        {payroll ? "Contractor take-home estimate" : "Check a rate or tax ID"} ·{" "}
        {country} / {currency}
      </summary>
      <div className="mt-3 grid gap-3">
        {!payroll && (
          <select
            aria-label="Tax lookup"
            disabled={busy}
            className={field}
            value={action}
            onChange={(e) => {
              choose(e.target.value);
              edit("");
              show(null);
            }}
          >
            <option value="rate">Standard rate</option>
            <option value="validate">Check {idNames[country]}</option>
          </select>
        )}
        {payroll && (
          <p>
            Annual self-employed income using rel.tax defaults. Check the
            returned tax year. This estimate never posts to employee payroll.
          </p>
        )}
        {isRate &&
          country === "IN" &&
          (invoice ? (
            <p>
              Default slab {invoice.taxRate}%. Issuance checks each line
              separately.
            </p>
          ) : (
            <select
              disabled={busy}
              className={field}
              aria-label="GST slab"
              value={value}
              onChange={(e) => {
                edit(e.target.value);
                show(null);
              }}
            >
              <option value="">Select GST slab</option>
              {[0, 5, 12, 18, 28].map((x) => (
                <option key={x} value={"GST_" + x}>
                  {x}%
                </option>
              ))}
            </select>
          ))}
        {(isId || payroll || (isRate && postal && !invoice)) && (
          <label>
            {isId
              ? idNames[country]
              : payroll
                ? "Annual income in " + currency
                : country === "CA"
                  ? "Postal code"
                  : "ZIP code"}
            <input
              autoComplete="off"
              maxLength={32}
              disabled={busy}
              className={field}
              value={value}
              onChange={(e) => {
                edit(e.target.value);
                show(null);
              }}
            />
          </label>
        )}
        {isId && ["AU", "GB"].includes(country) && (
          <p>
            Eligible numbers are sent to Avatcado for a registry check on a
            cache miss.
          </p>
        )}
        {isRate && postal && invoice && (
          <p>
            Destination {destination?.postalCode || "required below"}. Postal
            rates are estimates.
          </p>
        )}
        {needsRegion && (
          <select
            disabled={busy}
            aria-label="Tax region"
            className={field}
            value={region}
            onChange={(e) => {
              setRegion(e.target.value);
              show(null);
            }}
          >
            <option value="">Choose region</option>
            {(country === "GB"
              ? ["england", "scotland"]
              : "AB BC MB NB NL NS NT NU ON PE QC SK YT".split(" ")
            ).map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        )}
        <button
          className={button}
          type="button"
          disabled={
            busy ||
            (needsRegion && !region) ||
            (isRate && postal && invoice && !destination?.postalCode) ||
            ((!isRate || (!invoice && (postal || country === "IN"))) &&
              !value.trim())
          }
          onClick={lookup}
        >
          {busy
            ? "Checking…"
            : isId
              ? "Check ID"
              : payroll
                ? "Estimate take-home"
                : "Check rate"}
        </button>
        <div aria-live="polite">
          {result?.error && (
            <p role="alert">
              Unable to verify · {result.error.replaceAll("_", " ")}
            </p>
          )}
          {output && (
            <>
              <p className="font-semibold">
                {isId
                  ? output.valid
                    ? result.validation_level === "LOCAL_FORMAT_ONLY"
                      ? "Format passed only"
                      : "Registry match"
                    : "Check failed"
                  : isRate
                    ? output.rate_percent +
                      "% · " +
                      (output.state_code || country)
                    : output.tax_year +
                      " · " +
                      currency +
                      " " +
                      output.yearly.net +
                      " net per year"}
              </p>
              {payroll && (
                <p>
                  Annual deductions {currency} {output.yearly.totalDeductions} ·
                  Monthly net {currency} {output.monthly.net}
                </p>
              )}
              {meta.degraded && (
                <p className="font-semibold text-amber-800">
                  Historical result only · {meta.stale_reason}. Do not use for
                  issuance or current verification.
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {[meta.cache_status, result.validation_level, meta.provider]
                  .filter(Boolean)
                  .map((x) => (
                    <span
                      className="rounded-md bg-muted px-2 py-1 text-xs"
                      key={x}
                    >
                      {x}
                    </span>
                  ))}
              </div>
              {meta.fetched_at && (
                <p className="mt-2 text-xs">
                  Checked {new Date(meta.fetched_at).toLocaleString()}
                </p>
              )}
              {mismatch && (
                <p role="alert">Check the destination state or province.</p>
              )}
              {applicable && (
                <button
                  className="mt-3 rounded-lg border p-2"
                  type="button"
                  onClick={apply}
                >
                  Replace manual preview rates · recheck on save
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </details>
  );
}
