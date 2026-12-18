export const HR_PAYROLL_COUNTRIES = Object.freeze(["IN","US","GB","AE","CA","AU","SG"]);
export const HR_RULE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const dateOnly = (value, field) => {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) throw new Error(`INVALID_${field.toUpperCase()}`);
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw new Error(`INVALID_${field.toUpperCase()}`);
  return date;
};
const finiteNonNegative = (value, field) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`INVALID_${field.toUpperCase()}`);
  return n;
};

/** Calculates UAE private-sector expatriate gratuity under the standard statutory scheme.
 * Emirati pension cases, DIFC/ADGM regimes and employers enrolled in the alternative
 * savings scheme must use their own verified rule sets instead of this calculation.
 */
export function calculateUaeGratuity(input) {
  const basicMonthlyWage = finiteNonNegative(input?.basicMonthlyWage, "basic_monthly_wage");
  if (basicMonthlyWage === 0) throw new Error("BASIC_WAGE_REQUIRED");
  if (input?.workerCategory !== "expatriate") throw new Error("UAE_PENSION_OR_SPECIAL_SCHEME_REQUIRED");
  if (input?.scheme && input.scheme !== "standard") throw new Error("UAE_SPECIAL_EOS_SCHEME_REQUIRED");
  if (!["full_time", "part_time", "job_sharing"].includes(input?.contractType)) throw new Error("CONTRACT_TYPE_REQUIRED");
  const start = dateOnly(input.serviceStart, "service_start");
  const end = dateOnly(input.serviceEnd, "service_end");
  if (end < start) throw new Error("INVALID_SERVICE_PERIOD");
  const unpaidAbsenceDays = finiteNonNegative(input.unpaidAbsenceDays ?? 0, "unpaid_absence_days");
  const elapsedDays = Math.floor((end - start) / 86400000) + 1;
  const serviceDays = Math.max(0, elapsedDays - unpaidAbsenceDays);
  if (serviceDays < 365) return { eligible: false, amount: 0, currency: "AED", serviceDays, reason: "MINIMUM_ONE_YEAR_NOT_MET" };
  const years = serviceDays / 365;
  const firstFiveYears = Math.min(years, 5);
  const laterYears = Math.max(0, years - 5);
  const dailyBasicWage = basicMonthlyWage / 30;
  let amount = dailyBasicWage * (21 * firstFiveYears + 30 * laterYears);
  if (input.contractType === "part_time" || input.contractType === "job_sharing") {
    const annualHours = finiteNonNegative(input.annualContractHours, "annual_contract_hours");
    const fullTimeHours = finiteNonNegative(input.fullTimeAnnualHours, "full_time_annual_hours");
    if (annualHours <= 0 || fullTimeHours <= 0 || annualHours > fullTimeHours) throw new Error("INVALID_PART_TIME_HOURS");
    amount *= annualHours / fullTimeHours;
  } else if (input.contractType && input.contractType !== "full_time") {
    throw new Error("UNSUPPORTED_CONTRACT_TYPE");
  }
  amount = Math.min(amount, basicMonthlyWage * 24);
  return { eligible: true, amount: Math.round((amount + Number.EPSILON) * 100) / 100, currency: "AED", serviceDays, serviceYears: years, dailyBasicWage };
}

/** Generic, auditable statutory component calculator. It never invents rates:
 * every component must come from a verified, effective-dated country rule set.
 */
export function calculateCountryPayroll(input) {
  const countryCode = String(input?.countryCode || "").toUpperCase();
  if (!HR_PAYROLL_COUNTRIES.includes(countryCode)) throw new Error("UNSUPPORTED_PAYROLL_COUNTRY");
  const effectiveDate = dateOnly(input?.effectiveDate, "effective_date");
  const ruleSet = input?.ruleSet;
  if (!ruleSet || ruleSet.status !== "verified" || ruleSet.countryCode !== countryCode) throw new Error("VERIFIED_COUNTRY_RULES_REQUIRED");
  const starts = dateOnly(ruleSet.effectiveFrom, "rule_effective_from");
  const ends = dateOnly(ruleSet.effectiveTo, "rule_effective_to");
  if (starts > effectiveDate || ends < effectiveDate) throw new Error("COUNTRY_RULES_OUT_OF_DATE");
  if (!Array.isArray(ruleSet.components) || !ruleSet.components.length) throw new Error("COUNTRY_RULES_EMPTY");
  const gross = finiteNonNegative(input.gross, "gross");
  const breakdown = {};
  let employeeDeductions = 0;
  let employerContributions = 0;
  for (const component of ruleSet.components) {
    if (!component?.code || !["flat_rate","progressive","fixed"].includes(component.method)) throw new Error("INVALID_STATUTORY_COMPONENT");
    const base = finiteNonNegative(input.bases?.[component.code] ?? gross, "component_base");
    let employee = 0;
    let employer = 0;
    if (component.method === "fixed") {
      employee = finiteNonNegative(component.employeeFixed ?? 0, "employee_fixed");
      employer = finiteNonNegative(component.employerFixed ?? 0, "employer_fixed");
    } else if (component.method === "flat_rate") {
      const er = finiteNonNegative(component.employeeRate ?? 0, "employee_rate");
      const rr = finiteNonNegative(component.employerRate ?? 0, "employer_rate");
      if (er > 1 || rr > 1) throw new Error("INVALID_STATUTORY_RATE");
      const cap = component.baseCap == null ? base : Math.min(base, finiteNonNegative(component.baseCap, "base_cap"));
      employee = cap * er;
      employer = cap * rr;
    } else {
      if (!Array.isArray(component.brackets) || !component.brackets.length) throw new Error("PROGRESSIVE_BRACKETS_REQUIRED");
      let previous = 0;
      for (const bracket of component.brackets) {
        const upper = bracket.upTo == null ? Infinity : finiteNonNegative(bracket.upTo, "bracket_limit");
        const rate = finiteNonNegative(bracket.rate, "bracket_rate");
        if (rate > 1 || upper <= previous) throw new Error("INVALID_PROGRESSIVE_BRACKET");
        employee += Math.max(0, Math.min(base, upper) - previous) * rate;
        previous = upper;
        if (base <= upper) break;
      }
    }
    employee = Math.round((employee + Number.EPSILON) * 100) / 100;
    employer = Math.round((employer + Number.EPSILON) * 100) / 100;
    breakdown[component.code] = { base, employee, employer, method: component.method, sourceRef: component.sourceRef || null };
    employeeDeductions += employee;
    employerContributions += employer;
  }
  const net = Math.round((gross - employeeDeductions + Number.EPSILON) * 100) / 100;
  if (net < 0) throw new Error("NEGATIVE_NET_PAY");
  return {
    countryCode, currency: ruleSet.currency, effectiveDate: input.effectiveDate,
    gross: Math.round(gross * 100) / 100,
    employeeDeductions: Math.round(employeeDeductions * 100) / 100,
    employerContributions: Math.round(employerContributions * 100) / 100,
    net, breakdown, ruleSetVersion: ruleSet.version, finalizable: true,
  };
}

/** Cache only public statutory rule data. Expired data may be shown as a clearly
 * degraded estimate during an upstream outage, but can never finalize payroll.
 */
export async function getCountryRulesWithCache({ countryCode, cache, fetchRules, now = () => Date.now() }) {
  const cc = String(countryCode || "").toUpperCase();
  if (!HR_PAYROLL_COUNTRIES.includes(cc)) throw new Error("UNSUPPORTED_PAYROLL_COUNTRY");
  const cached = await cache.get(cc);
  const fetchedAt = cached?.fetchedAt ? new Date(cached.fetchedAt).getTime() : 0;
  const cacheAge = now() - fetchedAt;
  const fresh = cached?.ruleSet?.status === "verified" && Number.isFinite(fetchedAt) && cacheAge >= 0 && cacheAge < HR_RULE_CACHE_TTL_MS;
  if (fresh) return { ruleSet: cached.ruleSet, cacheStatus: "HIT_FRESH", finalizable: true };
  try {
    const ruleSet = await fetchRules(cc);
    if (!ruleSet || ruleSet.countryCode !== cc || ruleSet.status !== "verified") throw new Error("UNVERIFIED_COUNTRY_RULES");
    const fetchedAtIso = new Date(now()).toISOString();
    await cache.set(cc, { ruleSet, fetchedAt: fetchedAtIso });
    return { ruleSet, cacheStatus: "MISS_REFRESHED", finalizable: true };
  } catch (error) {
    if (cached?.ruleSet) return {
      ruleSet: cached.ruleSet, cacheStatus: "FALLBACK_STALE", finalizable: false,
      staleSince: cached.fetchedAt || null, warningCode: error?.message || "RULE_PROVIDER_UNAVAILABLE",
    };
    throw error;
  }
}
