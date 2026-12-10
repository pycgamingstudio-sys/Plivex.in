const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const CURRENCY = /^[A-Z]{3}$/;
const MIN_PERIODS = 3;
const PRE_TREND_TOLERANCE = 0.2;

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
function slope(values) {
  const xMean = (values.length - 1) / 2;
  const yMean = mean(values);
  let numerator = 0, denominator = 0;
  values.forEach((value, index) => {
    numerator += (index - xMean) * (value - yMean);
    denominator += (index - xMean) ** 2;
  });
  return denominator ? numerator / denominator : 0;
}

export function analyzeNovaCausalEvidence(input = {}) {
  const interventionPeriod = String(input.interventionPeriod ?? "").trim();
  const currency = String(input.currency ?? "").trim().toUpperCase();
  if (!PERIOD.test(interventionPeriod) || !CURRENCY.test(currency)) return { ok: false, error: "INVALID_CAUSAL_CONTEXT" };
  if (input.interventionDefined !== true || input.confoundersReviewed !== true || input.controlGroupComparable !== true || String(input.outcomeDefinition ?? "").trim().length < 3) {
    return { ok: false, error: "INTERVENTION_CONTROL_AND_CONFOUNDER_REVIEW_REQUIRED" };
  }
  const treated = Array.isArray(input.treatedSeries) ? input.treatedSeries : [];
  const control = Array.isArray(input.controlSeries) ? input.controlSeries : [];
  if (!treated.length || treated.length !== control.length) return { ok: false, error: "MATCHED_CONTROL_SERIES_REQUIRED" };
  const byPeriod = new Map();
  for (let i = 0; i < treated.length; i += 1) {
    const t = treated[i], c = control[i];
    if (!PERIOD.test(String(t?.period ?? "")) || t.period !== c?.period
      || !Number.isFinite(t?.value) || !Number.isFinite(c?.value)
      || t.currency !== currency || c.currency !== currency
      || !Number.isInteger(t.sampleSize) || t.sampleSize < 1
      || !Number.isInteger(c.sampleSize) || c.sampleSize < 1
      || byPeriod.has(t.period)) return { ok: false, error: "INVALID_OR_UNMATCHED_OBSERVATIONS" };
    byPeriod.set(t.period, { treated: t.value, control: c.value, treatedSampleSize: t.sampleSize, controlSampleSize: c.sampleSize });
  }
  const periods = [...byPeriod.keys()].sort();
  if (periods.some((period, index) => index > 0 && period !== nextMonth(periods[index - 1]))) {
    return { ok: false, error: "CONSECUTIVE_MONTHS_REQUIRED" };
  }
  const pre = periods.filter((period) => period < interventionPeriod);
  const post = periods.filter((period) => period >= interventionPeriod);
  if (pre.length < MIN_PERIODS || post.length < MIN_PERIODS) return { ok: false, error: "THREE_PRE_AND_POST_PERIODS_REQUIRED" };
  const treatedPre = pre.map((period) => byPeriod.get(period).treated);
  const controlPre = pre.map((period) => byPeriod.get(period).control);
  const treatedPost = post.map((period) => byPeriod.get(period).treated);
  const controlPost = post.map((period) => byPeriod.get(period).control);
  const treatedSlope = slope(treatedPre), controlSlope = slope(controlPre);
  const trendScale = Math.max(1, Math.abs(mean(treatedPre)), Math.abs(mean(controlPre)));
  const preTrendDifferenceRatio = Math.abs(treatedSlope - controlSlope) / trendScale;
  const parallelTrendsCompatible = preTrendDifferenceRatio <= PRE_TREND_TOLERANCE;
  const weightedMean = (selectedPeriods, valueKey, sizeKey) => {
    const totalSize = selectedPeriods.reduce((sum, period) => sum + byPeriod.get(period)[sizeKey], 0);
    return selectedPeriods.reduce((sum, period) => sum + byPeriod.get(period)[valueKey] * byPeriod.get(period)[sizeKey], 0) / totalSize;
  };
  const differenceInDifferences = (weightedMean(post, "treated", "treatedSampleSize") - weightedMean(pre, "treated", "treatedSampleSize"))
    - (weightedMean(post, "control", "controlSampleSize") - weightedMean(pre, "control", "controlSampleSize"));
  const causalEstimateAvailable = parallelTrendsCompatible;
  return {
    ok: true,
    status: causalEstimateAvailable ? "assumption_bounded_estimate" : "association_only",
    currency,
    interventionPeriod,
    outcomeDefinition: String(input.outcomeDefinition).trim().slice(0, 120),
    periods: { pre: pre.length, post: post.length },
    preTrend: { treatedSlope, controlSlope, differenceRatio: preTrendDifferenceRatio, compatible: parallelTrendsCompatible, tolerance: PRE_TREND_TOLERANCE },
    differenceInDifferences,
    causalEstimateAvailable,
    interpretation: causalEstimateAvailable
      ? "Difference-in-differences estimate under the documented intervention, matched-control and parallel-trend assumptions. This is not proof of causation."
      : "Only an association can be reported: the pre-intervention trends are not sufficiently parallel for this estimate.",
    caveats: ["Monthly aggregate observations do not establish random assignment.", "Unmeasured confounders and concurrent changes may remain.", "Do not combine currencies or infer effects outside the observed periods."],
  };
}

function nextMonth(period) {
  const [year, month] = period.split("-").map(Number);
  return month === 12 ? String(year + 1).padStart(4, "0") + "-01" : String(year).padStart(4, "0") + "-" + String(month + 1).padStart(2, "0");
}
