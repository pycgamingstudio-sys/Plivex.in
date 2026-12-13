import { useRef, useState } from "react";
import { supabase } from "@/api/backendClient";
import { formatMinorCurrency } from "@/global/money/format-minor-currency.js";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const button = "rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";

export default function WorkspaceEntityReports({ workspaceId, role, locale }) {
  const [result, setResult] = useState(null);
  const period = useRef(null);
  const [fx, setFx] = useState(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (name, payload) => {
    const { data, error } = await supabase.rpc(name, { p_workspace_id: workspaceId, ...payload });
    if (error || !data?.ok) throw new Error(error?.message || data?.reason || "Could not load entity balances.");
    return data;
  };
  const readReport = async () => {
    const form = new FormData(period.current);
    const args = { p_from: form.get("from"), p_through: form.get("through") };
    const report = await send("main_workspace_entity_trial_balance", args);
    setResult(report);
    if (report.can_consolidate) setFx(await send("main_workspace_fx_close_review", args));
  };
  const run = async (event, elimination = false) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setStatus("");
    setResult(null);
    setFx(null);
    try {
      if (elimination) {
        await send("main_workspace_approve_interentity_elimination", {
          p_first_journal_id: form.get("first"), p_second_journal_id: form.get("second"), p_reference: form.get("reference"),
        });
        setStatus("Elimination approved.");
      }
      await readReport();
    } catch (error) {
      setStatus(error.message.replaceAll("_", " "));
    } finally {
      setBusy(false);
    }
  };

  const choices = (result?.journal_candidates || []).map(journal => (
    <option key={journal.id} value={journal.id}>{journal.legal_name} · {journal.entry_date} · {journal.memo}</option>
  ));
  return <section className="space-y-3 rounded-2xl border bg-white p-4 sm:p-5">
    <h2 className="font-semibold">Entity and branch trial balance</h2>
    <form ref={period} onSubmit={event => run(event)} className="flex flex-wrap items-end gap-2">
      <label className="text-xs">From<input required name="from" type="date" className={field} /></label>
      <label className="text-xs">Through<input required name="through" type="date" className={field} /></label>
      <button className={button} disabled={busy}>Run report</button>
    </form>
    {status && <p role="status" className="text-xs">{status}</p>}
    {result?.available === false && <p role="status" className="text-xs">This workspace has no linked entity ledger.</p>}
    {result?.available && <>
      {result.unconverted_count > 0 && <p role="status" className="text-xs text-amber-800">{result.unconverted_count} journal(s) need a functional currency amount before inclusion.</p>}
      <BalanceTable rows={result.scope_balances} scoped locale={locale} />
      {result.can_consolidate && <>
        <h3 className="font-semibold">Consolidated balances by currency</h3>
        <BalanceTable rows={result.consolidated_balances} locale={locale} />
        {result.translation_rates.length > 1 && <details className="space-y-2 rounded-lg border p-3 text-xs">
          <summary className="cursor-pointer font-semibold">Management view in {result.presentation_currency}</summary>
          <p>Uses closing spot rates across all accounts. Review the individual currency balances for statutory close.</p>
          <ul className="list-disc pl-5">{result.translation_rates.map(rate => <li key={rate.currency_code}>
            {rate.currency_code} · {rate.rate ? rate.rate + " as of " + rate.effective_date : "Rate missing"}
          </li>)}</ul>
          {result.translation_ready ? <BalanceTable rows={result.translated_balances} locale={locale} /> :
            <p role="status" className="text-amber-800">Resolve missing rates and unconverted journals to see translated balances.</p>}
        </details>}
        {result.eliminations.length > 0 && <ul className="list-disc pl-5 text-xs">{result.eliminations.map(item => <li key={item.id}>{item.reference}</li>)}</ul>}
      </>}
      {role === "admin" && result.can_consolidate && choices.length > 1 && <form onSubmit={event => run(event, true)} className="grid gap-2 border-t pt-3 sm:grid-cols-2">
        <p className="text-xs sm:col-span-2">Only pair journals dedicated to the same internal transaction. Approval removes both journals from this consolidated view.</p>
        <label className="text-xs">First entity journal<select name="first" className={field} required><option value="">Choose journal</option>{choices}</select></label>
        <label className="text-xs">Second entity journal<select name="second" className={field} required><option value="">Choose journal</option>{choices}</select></label>
        <label className="text-xs sm:col-span-2">Elimination reference<input className={field} name="reference" required minLength={5} maxLength={250} /></label>
        <button className={button} disabled={busy}>Approve elimination</button>
      </form>}
      {fx?.available && <section className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">Supplier FX close reconciliation</h3>
        {fx.currencies.length === 0 && <p className="text-xs text-slate-600">No foreign-currency supplier settlements or revaluations for this period.</p>}
        {fx.currencies.map(row => {
          const amount = value => formatAmount(value, row.currency, locale);
          return <details key={row.currency} className="rounded-lg border p-2 text-xs">
            <summary className="cursor-pointer font-semibold">{row.currency} · {row.differences} difference(s)</summary>
            <p>Realized gain/loss · expected {amount(row.realized_expected_minor)} · posted {amount(row.realized_posted_minor)}</p>
            <p>Unrealized gain/loss · expected {amount(row.unrealized_expected_minor)} · posted {amount(row.unrealized_posted_minor)}</p>
            {row.exceptions.map(item => <p key={item.source_id}>{item.date} · {item.source_type.replaceAll("_", " ")} · {item.source_id} · expected {amount(item.expected_minor)} · posted {amount(item.posted_minor)}</p>)}
          </details>;
        })}
        {fx.open_supplier_positions.length > 0 && <div className="space-y-1 text-xs">
          <h4 className="font-semibold">Open supplier positions at close</h4>
          {fx.open_supplier_positions.map(position => <p key={position.id} className="border-t py-1">
            {position.invoice_number} · open {formatAmount(position.open_minor,position.currency,locale)} · carrying {formatAmount(position.carrying_minor,position.base_currency,locale)}
            {position.closing_minor === null ? " · Closing amount unavailable" :
              " · Closing value " + formatAmount(position.closing_minor,position.base_currency,locale) +
              " · Unposted gain/loss " + formatAmount(position.unposted_gain_minor,position.base_currency,locale) + " · Rate date " + position.rate_date}
          </p>)}
        </div>}
      </section>}
    </>}
  </section>;
}

function formatAmount(value, currencyCode, locale) {
  try {
    const [whole, fractional = ""] = String(value).split(".");
    const halfMinor = Number(fractional[0] || 0) >= 5 ? (whole.startsWith("-") ? -1n : 1n) : 0n;
    return formatMinorCurrency(BigInt(whole) + halfMinor, { currencyCode, locale: locale || "en" });
  }
  catch { return value + " minor units"; }
}

function BalanceTable({ rows, scoped = false, locale }) {
  if (!rows.length) return <p className="text-xs text-slate-600">No posted balances for this period.</p>;
  const money = (value, code) => formatAmount(value, code, locale);
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[540px] text-left text-xs">
      <thead><tr className="border-b">{scoped && <th className="py-2">Entity / branch</th>}<th>Account</th><th>Currency</th><th>Debits</th><th>Credits</th></tr></thead>
      <tbody>{rows.map(row => <tr className="border-b" key={[row.legal_entity_id, row.branch_id, row.currency_code, row.code].join(":")}>
        {scoped && <td className="py-2">{row.legal_name} · {row.branch_name || "Unassigned"}</td>}
        <td>{row.code} · {row.account_name}</td><td>{row.currency_code}</td>
        <td>{money(row.debit_minor,row.currency_code)}</td><td>{money(row.credit_minor,row.currency_code)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
