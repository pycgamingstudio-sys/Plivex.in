import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCountryPayroll, calculateUaeGratuity, getCountryRulesWithCache, HR_RULE_CACHE_TTL_MS,
} from "../../../supabase/functions/_shared/hr-payroll-engine.mjs";

const verifiedRules = {
  countryCode: "AE", currency: "AED", status: "verified", version: "qa-1",
  effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31",
  components: [
    { code: "employee_pension", method: "flat_rate", employeeRate: 0.05, employerRate: 0.12, baseCap: 10000, sourceRef: "qa-source" },
    { code: "income_tax", method: "fixed", employeeFixed: 0, employerFixed: 0 },
  ],
};

test("UAE standard expatriate gratuity applies 21/30 day bands and two-year cap", () => {
  const result = calculateUaeGratuity({
    workerCategory: "expatriate", scheme: "standard", contractType: "full_time",
    basicMonthlyWage: 6000, serviceStart: "2018-01-01", serviceEnd: "2026-01-01",
    unpaidAbsenceDays: 0,
  });
  assert.equal(result.eligible, true);
  const years = result.serviceDays / 365;
  const expected = (Math.min(years, 5) * 21 + Math.max(0, years - 5) * 30) * (6000 / 30);
  assert.equal(result.amount, Math.round(expected * 100) / 100);
});

test("UAE gratuity is capped at two years of basic wage", () => {
  const result = calculateUaeGratuity({
    workerCategory: "expatriate", contractType: "full_time", basicMonthlyWage: 5000,
    serviceStart: "2000-01-01", serviceEnd: "2025-12-31",
  });
  assert.equal(result.amount, 120000);
});

test("UAE gratuity excludes service below one year and requires a separate Emirati pension path", () => {
  const short = calculateUaeGratuity({
    workerCategory: "expatriate", basicMonthlyWage: 5000,
    serviceStart: "2026-01-01", serviceEnd: "2026-06-30",
  });
  assert.equal(short.eligible, false);
  assert.throws(() => calculateUaeGratuity({
    workerCategory: "uae_national", basicMonthlyWage: 5000,
    serviceStart: "2020-01-01", serviceEnd: "2026-01-01",
  }), /UAE_PENSION_OR_SPECIAL_SCHEME_REQUIRED/);
});

test("UAE part-time gratuity is pro-rated by contracted hours", () => {
  const result = calculateUaeGratuity({
    workerCategory: "expatriate", contractType: "part_time", basicMonthlyWage: 6000,
    annualContractHours: 900, fullTimeAnnualHours: 1800,
    serviceStart: "2020-01-01", serviceEnd: "2021-01-01",
  });
  const expected = (result.serviceDays / 365) * 21 * (6000 / 30) * 0.5;
  assert.equal(result.amount, Math.round(expected * 100) / 100);
});

test("global payroll only calculates with a verified effective country ruleset", () => {
  assert.throws(() => calculateCountryPayroll({
    countryCode: "AE", effectiveDate: "2026-06-01", gross: 10000, ruleSet: { ...verifiedRules, status: "draft" },
  }), /VERIFIED_COUNTRY_RULES_REQUIRED/);
  const result = calculateCountryPayroll({
    countryCode: "AE", effectiveDate: "2026-06-01", gross: 10000, ruleSet: verifiedRules,
  });
  assert.equal(result.employeeDeductions, 500);
  assert.equal(result.employerContributions, 1200);
  assert.equal(result.net, 9500);
});

test("global payroll rejects rule sets outside their effective period", () => {
  assert.throws(() => calculateCountryPayroll({
    countryCode: "AE", effectiveDate: "2027-01-01", gross: 10000, ruleSet: verifiedRules,
  }), /COUNTRY_RULES_OUT_OF_DATE/);
});

test("30-day statutory rules cache uses fresh values and marks stale fallback non-finalizable", async () => {
  let now = Date.parse("2026-06-01T00:00:00.000Z");
  let stored = { ruleSet: verifiedRules, fetchedAt: new Date(now).toISOString() };
  const cache = { get: async () => stored, set: async (_cc, value) => { stored = value; } };
  const fresh = await getCountryRulesWithCache({ countryCode: "AE", cache, fetchRules: async () => { throw new Error("offline"); }, now: () => now });
  assert.equal(fresh.cacheStatus, "HIT_FRESH");
  now += HR_RULE_CACHE_TTL_MS + 1;
  const stale = await getCountryRulesWithCache({ countryCode: "AE", cache, fetchRules: async () => { throw new Error("offline"); }, now: () => now });
  assert.equal(stale.cacheStatus, "FALLBACK_STALE");
  assert.equal(stale.finalizable, false);
});
