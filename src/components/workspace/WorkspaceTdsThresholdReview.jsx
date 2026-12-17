import { useEffect, useState } from "react";
import { useBrandedDialog } from "@/components/ui/branded-dialog";

const emptyRule = { rule_key: "", effective_from: "", effective_until: "", official_source: "", rate_bps: "", single_threshold_minor: "", annual_threshold_minor: "", alert_bps: "", threshold_is_inclusive: false, calculation_basis: "transaction" };
const labelText = { rule_key: "Rule code", effective_from: "Effective from", effective_until: "Effective through", official_source: "Official source and eligible deductee class", rate_bps: "Rate (basis points)", single_threshold_minor: "Single transaction threshold (paise)", annual_threshold_minor: "Annual threshold (paise)", alert_bps: "Alert fraction (basis points)" };
const style = "min-h-11 w-full rounded-xl border px-3";
const button = "min-h-11 rounded-xl border px-3 font-medium text-[#123BB0] disabled:opacity-50";
const money = value => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value) / 100);

export default function WorkspaceTdsThresholdReview({ call }) {
  const [data, setData] = useState(null);
  const [rule, setRule] = useState(emptyRule);
  const [input, setInput] = useState({ journal_id: "", pan: "", rule_key: "" });
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { confirm } = useBrandedDialog();
  const run = async (operation, payload) => call("tds_threshold", { operation, input: payload });
  useEffect(() => {
    let active = true;
    call("tds_threshold", { operation: "list", input: {} }).then(value => { if (active) setData(value); })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [call]);
  const submit = async (operation, payload) => {
    setBusy(true); setMessage(""); setResult(null);
    try {
      const value = await run(operation, payload);
      if (operation === "preview" || operation === "record") setResult(value);
      if (operation !== "preview") setData(await run("list", {}));
      if (operation === "draft") setRule(emptyRule);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3 rounded-2xl border bg-blue-50/40 p-4 text-sm" aria-label="TDS threshold review">
    <h3 className="font-semibold">TDS threshold review</h3>
    <p>Use posted expense journals in order, starting at the beginning of the financial year. An independent accountant or admin must verify a rule before recording a review.</p>
    {message && <p role="alert">{message}</p>}
    {!data && !message && <p role="status">Loading threshold rules…</p>}
    <details className="rounded-xl bg-white p-3"><summary className="cursor-pointer font-medium">Add a dated draft rule</summary>
      <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={event => {
        event.preventDefault();
        submit("draft", Object.fromEntries(Object.entries(rule).map(([key, value]) => [key, value === "" ? null : value])));
      }}>
        {Object.entries(labelText).map(([key, label]) => <label key={key}>{label}<input className={style} required={!key.includes("threshold_minor")}
          type={key.startsWith("effective_") ? "date" : key.endsWith("bps") || key.endsWith("minor") ? "number" : "text"}
          value={rule[key]} onChange={event => setRule({...rule, [key]: event.target.value})} /></label>)}
        <label>Calculation basis<select className={style} value={rule.calculation_basis} onChange={event => setRule({...rule, calculation_basis: event.target.value})}>
          <option value="transaction">Transaction amount</option><option value="annual_total">Year total less prior deduction</option><option value="annual_excess">Year amount above threshold less prior deduction</option>
        </select></label>
        <label className="self-center"><input type="checkbox" checked={rule.threshold_is_inclusive} onChange={event => setRule({...rule, threshold_is_inclusive: event.target.checked})} /> Include the exact threshold</label>
        <button className={button} disabled={busy}>Save draft rule</button>
      </form>
    </details>
    {data?.rules?.map(row => <div key={row.id} className="rounded-xl bg-white p-2">
      <p><strong>{row.rule_key}</strong> · {row.effective_from} to {row.effective_until} · {row.verified_at ? "Verified" : "Draft"}</p>
      <p>{row.official_source} · Rate {row.rate_bps / 100}% · {row.calculation_basis.replaceAll("_", " ")}</p>
      {!row.verified_at && <button className={button} type="button" disabled={busy} onClick={async () => {
        if (await confirm("Have you independently verified this rule, its thresholds, rate and effective dates?", { title: "Verify tax rule?", confirmLabel: "Verify rule" })) submit("verify", {rule_id: row.id});
      }}>Verify rule</button>}
    </div>)}
    <form className="grid gap-2 sm:grid-cols-3" onSubmit={event => { event.preventDefault(); submit("preview", input); }}>
      <label>Posted journal ID<input className={style} required value={input.journal_id} onChange={event => { setInput({...input, journal_id: event.target.value}); setResult(null); }} /></label>
      <label>Deductee PAN<input className={style} required maxLength={10} value={input.pan} onChange={event => { setInput({...input, pan: event.target.value.toUpperCase()}); setResult(null); }} /></label>
      <label>Rule code<select className={style} required value={input.rule_key} onChange={event => { setInput({...input, rule_key: event.target.value}); setResult(null); }}>
        <option value="">Choose rule</option>{[...new Set(data?.rules?.map(row => row.rule_key))].map(key => <option key={key}>{key}</option>)}
      </select></label><button className={button} disabled={busy}>Calculate review</button>
    </form>
    {result && <div className="rounded-xl bg-white p-3" role="status"><p>{result.alert.replaceAll("_", " ")} · {result.status} rule</p>
      <p>Journal {result.journal_number} · Current {money(result.gross_minor)} · Prior {money(result.prior_minor)} · Year total {money(result.aggregate_minor)} · Suggested deduction {money(result.deduction_minor)}</p>
      <p>{result.calculation_basis.replaceAll("_", " ")} × {result.rate_bps / 100}% · Prior reviewed deductions {money(result.previous_deduction_minor)}</p>
      {!result.review_id && result.status === "verified" && <button className={button} disabled={busy} onClick={() => submit("record", input)}>Record review</button>}
    </div>}
    {data?.reviews?.length > 0 && <details><summary>Recorded threshold checks</summary>{data.reviews.map(row => <p key={row.id}>
      {row.journal_date} · {row.result.journal_number} · {row.result.alert.replaceAll("_", " ")} · {money(row.result.deduction_minor)}
    </p>)}</details>}
  </section>;
}
