/**
 * Offline, deterministic India GST rule evaluator.
 *
 * The evaluator deliberately requires a complete 88-rule, source-backed local
 * rule pack. It never fetches rules or guesses a tax treatment. Until the
 * reviewed rule pack is supplied, all calculations fail closed.
 */
import { calculateLineTaxMinor } from "../money/rounding-policy.js";

export const INDIA_GST_RULESET_VERSION = "0.1.0";
export const INDIA_GST_EXPECTED_RULE_COUNT = 88;
const OFFICIAL_HOSTS = ["cbic-gst.gov.in", "gst.gov.in", "gstcouncil.gov.in", "taxinformation.cbic.gov.in"];
const CONTEXT_FIELDS = new Set([
  "supplyType", "sellerStateCode", "placeOfSupplyStateCode", "isRegisteredSeller",
  "isRegisteredRecipient", "isExport", "isImport", "reverseCharge", "taxCategory",
  "hsnSac", "turnoverCategory", "invoiceDate", "transactionValueMinor",
  "isCompositionScheme",
]);
const OPERATORS = new Set(["eq", "neq", "in", "gte", "lte", "exists"]);
const TREATMENTS = new Set(["standard", "reduced", "zero-rated", "exempt", "reverse-charge", "out-of-scope"]);

const validDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

function isOfficialSource(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      && OFFICIAL_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith("." + host));
  } catch {
    return false;
  }
}

function validateCondition(condition) {
  return condition && typeof condition === "object" && !Array.isArray(condition)
    && CONTEXT_FIELDS.has(condition.field) && OPERATORS.has(condition.op)
    && (condition.op === "exists" || Object.hasOwn(condition, "value"))
    && (condition.op !== "in" || Array.isArray(condition.value));
}

export function validateIndiaGstRulePack(rules) {
  if (!Array.isArray(rules) || rules.length !== INDIA_GST_EXPECTED_RULE_COUNT) {
    return { ok:false, code:"INDIA_GST_RULE_COUNT_REQUIRED", expected:INDIA_GST_EXPECTED_RULE_COUNT, actual:Array.isArray(rules) ? rules.length : 0 };
  }
  const ids = new Set();
  for (const rule of rules) {
    if (!rule || typeof rule !== "object" || Array.isArray(rule)
      || typeof rule.id !== "string" || !rule.id.trim() || ids.has(rule.id)
      || rule.countryCode !== "IN" || rule.currencyCode !== "INR"
      || typeof rule.version !== "string" || !rule.version.trim()
      || !validDate(rule.effectiveFrom) || (rule.effectiveTo && !validDate(rule.effectiveTo))
      || (rule.effectiveTo && rule.effectiveTo < rule.effectiveFrom)
      || !isOfficialSource(rule.sourceUrl)
      || !TREATMENTS.has(rule.treatment)
      || !Number.isSafeInteger(rule.rateUnits) || rule.rateUnits < 0 || rule.rateUnits > 100000
      || !Number.isSafeInteger(rule.priority)
      || !Array.isArray(rule.when) || rule.when.length === 0
      || rule.when.some((condition) => !validateCondition(condition))) {
      return { ok:false, code:"INDIA_GST_RULE_INVALID", ruleId:rule?.id || null };
    }
    ids.add(rule.id);
  }
  return { ok:true, count:rules.length, version:INDIA_GST_RULESET_VERSION };
}

function conditionMatches(condition, context) {
  const actual = context[condition.field];
  switch (condition.op) {
    case "exists": return condition.value === true ? actual !== undefined && actual !== null : actual === undefined || actual === null;
    case "eq": return actual === condition.value;
    case "neq": return actual !== condition.value;
    case "in": return condition.value.includes(actual);
    case "gte": return typeof actual === "number" && actual >= condition.value;
    case "lte": return typeof actual === "number" && actual <= condition.value;
    default: return false;
  }
}

export function evaluateIndiaGstRules({ rules, context, taxableMinor }) {
  const pack = validateIndiaGstRulePack(rules);
  if (!pack.ok) {
    return { ok:false, status:"needs_review", code:pack.code, message:"A complete, valid, source-backed local India GST rule pack is required; no rate was inferred." };
  }
  if (!context || typeof context !== "object" || Array.isArray(context)
    || !validDate(context.invoiceDate) || !Number.isSafeInteger(taxableMinor) || taxableMinor < 0) {
    return { ok:false, status:"needs_review", code:"INDIA_GST_CONTEXT_INVALID", message:"Invoice date, context and non-negative taxable minor amount are required." };
  }
  const matches = rules.filter((rule) =>
    context.invoiceDate >= rule.effectiveFrom
    && (!rule.effectiveTo || context.invoiceDate <= rule.effectiveTo)
    && rule.when.every((condition) => conditionMatches(condition, context)));
  if (!matches.length) return { ok:false, status:"needs_review", code:"INDIA_GST_RULE_NOT_FOUND", message:"No reviewed GST rule matches this supply. Keep the invoice in draft." };
  const highestPriority = Math.max(...matches.map((rule) => rule.priority));
  const selected = matches.filter((rule) => rule.priority === highestPriority);
  if (selected.length !== 1) return { ok:false, status:"needs_review", code:"INDIA_GST_RULE_AMBIGUOUS", message:"Multiple equally ranked GST rules match. Manual review is required." };
  const rule = selected[0];
  const taxMinor = calculateLineTaxMinor({ taxableMinor, rateUnits:rule.rateUnits });
  return {
    ok:true, status:"calculated", countryCode:"IN", currencyCode:"INR",
    taxableMinor, taxMinor, totalMinor:taxableMinor+taxMinor,
    treatment:rule.treatment, taxType:rule.taxType || null,
    ruleSnapshot:Object.freeze({
      id:rule.id, version:rule.version, effectiveFrom:rule.effectiveFrom,
      effectiveTo:rule.effectiveTo || null, sourceUrl:rule.sourceUrl,
      rateUnits:rule.rateUnits, treatment:rule.treatment, taxType:rule.taxType || null,
    }),
    warning:"Local rule-pack evaluation only. Rule applicability and source pack must be reviewed; this is not GSTN verification or legal advice.",
  };
}
