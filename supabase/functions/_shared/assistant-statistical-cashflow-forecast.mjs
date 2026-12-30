const finite = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" && (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const monthKey = (value) => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]);
  return month >= 1 && month <= 12 ? year * 12 + month - 1 : null;
};
const monthLabel = (key) => {
  const year = Math.floor(key / 12), month = key % 12 + 1;
  return year + "-" + String(month).padStart(2, "0") + "-01";
};
const median = (values) => {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const robustTrend = (values) => median(values.slice(1).map((value, index) => value - values[index]));
function oneStepForecast(values) {
  const recent = values.slice(-3);
  const weights = recent.map((_, index) => index + 1);
  const level = recent.reduce((sum, value, index) => sum + value * weights[index], 0) / weights.reduce((sum, value) => sum + value, 0);
  const trend = robustTrend(values.slice(-5));
  return level + trend * 0.5;
}

/** @param {{ movements?: Array<Record<string, unknown>>, asOfDate?: string, horizon?: number }} input */
export function buildNovaStatisticalCashflowForecast({ movements = [], asOfDate, horizon = 3 } = {}) {
  const asOfMonth = monthKey(asOfDate || new Date().toISOString().slice(0, 10));
  if (asOfMonth === null) return { status: "unavailable", reason: "invalid_as_of_date", forecasts: [] };
  const groups = new Map();
  const conflicts = new Set();
  for (const row of Array.isArray(movements) ? movements : []) {
    const month = monthKey(row?.month);
    const currency = String(row?.currency || "").trim().toUpperCase();
    const net = finite(row?.net_movement);
    const transactionCount = finite(row?.transaction_count);
    if (month === null || month >= asOfMonth || !/^[A-Z]{3}$/.test(currency) || net === null || transactionCount === null || transactionCount < 1) continue;
    const rows = groups.get(currency) || new Map();
    const unmatched = finite(row?.unmatched_count);
    if (rows.has(month) || !Number.isSafeInteger(transactionCount) || unmatched === null ||
        !Number.isSafeInteger(unmatched) || unmatched < 0 || unmatched > transactionCount) conflicts.add(currency);
    rows.set(month, {
      month,
      net,
      transactionCount,
      unmatchedCount: Math.max(0, finite(row?.unmatched_count) || 0),
    });
    groups.set(currency, rows);
  }
  const forecasts = [];
  for (const [currency, rows] of groups) {
    const history = [...rows.values()].sort((a, b) => a.month - b.month).slice(-6);
    const consecutive = history.length === 6 && history.every((item, index) => index === 0 || item.month === history[index - 1].month + 1);
    if (conflicts.has(currency)) {
      forecasts.push({currency, status:"review_required", reason:"conflicting_or_invalid_statement_counts"});
      continue;
    }
    if (!consecutive || history.at(-1)?.month !== asOfMonth-1) {
      forecasts.push({ currency, status: "insufficient_history", sample_months: history.length, required_months: 6 });
      continue;
    }
    const values = history.map((item) => item.net);
    const residuals = [];
    for (let index = 3; index < values.length; index += 1) {
      residuals.push(values[index] - oneStepForecast(values.slice(0, index)));
    }
    const mae = residuals.reduce((sum, value) => sum + Math.abs(value), 0) / Math.max(1, residuals.length);
    const center = median(values);
    const mad = median(values.map((value) => Math.abs(value - center)));
    const uncertainty = Math.max(mae, mad * 1.4826, 1);
    const unmatched = history.reduce((sum, item) => sum + item.unmatchedCount, 0);
    const transactions = history.reduce((sum, item) => sum + item.transactionCount, 0);
    const unmatchedRatio = transactions > 0 ? unmatched / transactions : 1;
    const recent = values.slice(-3);
    const weights = recent.map((_, index) => index + 1);
    const level = recent.reduce((sum, value, index) => sum + value * weights[index], 0) / weights.reduce((sum, value) => sum + value, 0);
    const trend = robustTrend(values.slice(-5));
    const periods = Math.max(1, Math.min(3, Number(horizon) || 3));
    const future = Array.from({ length: periods }, (_, index) => {
      const step = index + 1;
      const dampedTrend = trend * (1 - Math.pow(0.5, step));
      const projected = level + dampedTrend;
      return {
        month: monthLabel(asOfMonth + index),
        projected_net_movement: Number(projected.toFixed(2)),
        lower_bound: Number((projected - uncertainty).toFixed(2)),
        upper_bound: Number((projected + uncertainty).toFixed(2)),
      };
    });
    forecasts.push({
      currency,
      status: unmatchedRatio > 0.25 ? "review_required" : "experimental",
      sample_months: 6,
      backtest_count: residuals.length,
      backtest_mae: Number(mae.toFixed(2)),
      unmatched_transaction_ratio: Number(unmatchedRatio.toFixed(4)),
      history: history.map((item) => ({ month: monthLabel(item.month), net_movement: item.net, transaction_count: item.transactionCount, unmatched_count: item.unmatchedCount })),
      forecast: future,
      method: "weighted_recent_level_with_damped_median_trend",
      caveat: "Experimental estimate from six consecutive completed months of imported statement net movements. It is not a bank balance, live bank feed, guaranteed collection, or accounting forecast. Bounds are empirical and limited by the small backtest sample.",
    });
  }
  return {
    status: forecasts.some((item) => item.status === "experimental") ? "experimental" : forecasts.length ? "review_required" : "insufficient_history",
    source: "imported bank statement transactions",
    forecasts,
  };
}

// The longer horizon is a sensitivity calculation, not a statistical confidence interval.
export function cashHorizon(text) {
  const q = String(text ?? "").normalize("NFKC").trim().toLowerCase().replace(/[.!?।]+$/,"").replace(/\s+/g," ");
  const en = /^(?:show (?:me )?)?(?:cash ?flow (?:forecast|scenarios?) (?:for (?:the )?(?:next )?)?(6|12) months?|(6|12)[ -]month cash ?flow (?:forecast|scenarios?))$/.exec(q);
  if (en) return {months:Number(en[1]||en[2]),hi:false};
  const hi = /^(?:agle )?(6|12) (?:mahine|mahino|महीने|महीनों) (?:ka|का) (?:cash ?flow|कैश फ्लो)(?: forecast| batao| बताओ)?$/.exec(q);
  return hi ? {months:Number(hi[1]),hi:true} : null;
}

export function cashSensitivity(snapshot, request) {
  const {months,hi} = request;
  const missing = hi ? "Pichhle 6 poore mahino ki bank entries verify nahi hui. Imports aur matching check karein." :
    "I could not verify six recent complete months of statement activity. Check imports and matching.";
  if (![6,12].includes(months) || snapshot?.ok!==true || !snapshot.as_of_date) return missing;
  const result = buildNovaStatisticalCashflowForecast({movements:snapshot.actual_cash_movements,asOfDate:snapshot.as_of_date});
  if (!result.forecasts?.length) return missing;
  const lines = [snapshot.as_of_date+" · "+months+(hi?" mahine · bank movement ke scenarios":" months · bank movement scenarios")];
  for (const row of result.forecasts) {
    if (row.status!=="experimental" || !row.history) {
      lines.push(row.currency+" · "+missing);
      continue;
    }
    const values = row.history.map(item=>Math.round(item.net_movement*100));
    if (!values.every(n=>Number.isSafeInteger(n*months))) return missing;
    const levels = [Math.min(...values),median(values),Math.max(...values)];
    const format = n=>(n*months/100).toLocaleString(row.currency==="INR"?"en-IN":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2});
    lines.push(row.currency+" · "+levels.map(format).join(" / "));
    if (row.unmatched_transaction_ratio) lines.push((row.unmatched_transaction_ratio*100).toFixed(1)+(hi?"% entries unmatched hain.":"% of entries unmatched."));
    if (levels[0]<0) lines.push(hi?"Kamzor mahina repeat ho toh payments se pehle cash buffer check karein.":"Check your cash buffer before commitments if weak months repeat.");
  }
  lines.push(hi?"Pichhle 6 poore mahino ka sabse kam, median aur sabse zyada net movement × "+months+". Ye bank balance nahi hai. Seasonality aur naye orders shamil nahi hain.":
    "Lowest / median / highest monthly net movement in the last six completed months × "+months+". No opening balance, seasonality or new orders included.");
  return lines.join("\n");
}
