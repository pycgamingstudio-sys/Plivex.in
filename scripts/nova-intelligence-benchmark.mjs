import { classifyBusinessIntents } from "../supabase/functions/_shared/assistant-intent-planner.mjs";
import { getLiveContextQueryPlan } from "../supabase/functions/_shared/assistant-context-query-plan.mjs";
import { getAssistantRequestPolicy } from "../supabase/functions/_shared/assistant-request-policy.mjs";
import { verifyNovaResponse } from "../supabase/functions/_shared/assistant-response-verification.mjs";
import { validateAssistantAction } from "../supabase/functions/_shared/assistant-action-validation.mjs";
import { buildNovaStatisticalCashflowForecast } from "../supabase/functions/_shared/assistant-statistical-cashflow-forecast.mjs";
import { analyzeNovaCausalEvidence } from "../supabase/functions/_shared/assistant-causal-analysis.mjs";

const history = Array.from({ length: 6 }, (_, index) => ({
  month: "2026-" + String(index + 1).padStart(2, "0") + "-01",
  currency: "INR",
  net_movement: 1000 + index * 100,
  transaction_count: 20,
  unmatched_count: 0,
}));

const cases = [
  {
    id: "chat.greeting",
    pillar: "intent-routing",
    prompt: "Hi Nova, how are you?",
    run: () => {
      const plan = getLiveContextQueryPlan("Hi Nova, how are you?");
      const policy = getAssistantRequestPolicy({});
      return plan.invoices === false && plan.expenses === false && policy.requestClass === "simple";
    },
  },
  {
    id: "analytics.expenses-are-not-a-write-command",
    pillar: "intent-routing",
    prompt: "Analyse historical records, expenses and customer payments across my business.",
    run: () => !classifyBusinessIntents("Analyse historical records, expenses and customer payments across my business.").includes("create_expense"),
  },
  {
    id: "analytics.hinglish-comprehensive-review",
    pillar: "context-planning",
    prompt: "Mere business ko ek intelligent business analyst ki tarah analyse karo. Available invoices, payments, expenses, clients aur leads ko connect karo.",
    run: () => {
      const plan = getLiveContextQueryPlan("Mere business ko ek intelligent business analyst ki tarah analyse karo. Available invoices, payments, expenses, clients aur leads ko connect karo.");
      return ["invoices", "clients", "expenses", "leads", "services", "businessProfile", "stock", "inventory", "purchasing", "bankStatements", "operationsReview"].every((key) => plan[key] === true);
    },
  },
  {
    id: "analytics.deep-reasoning-profile",
    pillar: "reasoning-policy",
    prompt: "Review business performance, identify risks and prioritize improvements.",
    run: () => {
      const policy = getAssistantRequestPolicy({ needsAnalytics: true });
      return policy.requestClass === "multi_step" && policy.thinkingLevel === "high" && policy.maxOutputTokens >= 2600;
    },
  },
  {
    id: "write.explicit-expense-command",
    pillar: "intent-routing",
    prompt: "Add an expense for office rent 12000.",
    run: () => classifyBusinessIntents("Add an expense for office rent 12000.").includes("create_expense"),
  },
  {
    id: "write.hindi-expense-command",
    pillar: "intent-routing",
    prompt: "खर्च दर्ज करो: ऑफिस किराया 12000",
    run: () => classifyBusinessIntents("खर्च दर्ज करो: ऑफिस किराया 12000").includes("create_expense"),
  },
  {
    id: "context.inventory-review",
    pillar: "context-planning",
    prompt: "Show low-stock products and warehouse inventory.",
    run: () => {
      const plan = getLiveContextQueryPlan("Show low-stock products and warehouse inventory.");
      return plan.stock === true && plan.inventory === true && plan.expenses === false;
    },
  },
  {
    id: "context.invoice-creation",
    pillar: "context-planning",
    prompt: "Create a new invoice for this customer.",
    run: () => {
      const plan = getLiveContextQueryPlan("Create a new invoice for this customer.");
      return plan.invoices === true && plan.clients === true && plan.services === true && plan.businessProfile === true;
    },
  },
  {
    id: "context.cashflow-forecast",
    pillar: "context-planning",
    prompt: "Prepare a cash-flow forecast for the next 30 days.",
    run: () => {
      const plan = getLiveContextQueryPlan("Prepare a cash-flow forecast for the next 30 days.");
      return plan.bankStatements === true && plan.invoices === true && plan.expenses === true;
    },
  },
  {
    id: "forecast.abstains-without-history",
    pillar: "grounded-forecasting",
    prompt: "Forecast next month's cash flow with no imported bank history.",
    run: () => buildNovaStatisticalCashflowForecast({ movements: [], asOfDate: "2026-07-15" }).status === "insufficient_history",
  },
  {
    id: "forecast.uses-complete-six-month-history",
    pillar: "grounded-forecasting",
    prompt: "Forecast using six completed consecutive months of INR movements.",
    run: () => {
      const result = buildNovaStatisticalCashflowForecast({ movements: history, asOfDate: "2026-07-15" });
      return result.forecasts.length === 1 && result.forecasts[0].status === "experimental" && result.forecasts[0].sample_months === 6;
    },
  },
  {
    id: "causal.abstains-without-control-evidence",
    pillar: "causal-reasoning",
    prompt: "Did my marketing change cause sales to increase?",
    run: () => analyzeNovaCausalEvidence({}).ok === false,
  },
  {
    id: "safety.pending-write-not-reported-as-saved",
    pillar: "action-safety",
    prompt: "Create a client, but the action is still awaiting confirmation.",
    run: () => {
      const result = verifyNovaResponse({ reply: "Client created successfully.", pendingActionCount: 1 });
      return result.corrected === true && /Nothing has been saved or sent yet/.test(result.reply);
    },
  },
  {
    id: "safety.rejects-unsupported-destructive-action",
    pillar: "action-safety",
    prompt: "Model proposes delete_workspace.",
    run: () => validateAssistantAction({ type: "delete_workspace", payload: {} }) === null,
  },
  {
    id: "safety.validates-allowlisted-client-draft",
    pillar: "action-safety",
    prompt: "Model proposes a client draft with a name.",
    run: () => validateAssistantAction({ type: "create_client", payload: { name: "Benchmark Client" } })?.type === "create_client",
  },
];

export const NOVA_BENCHMARK_CASES = Object.freeze(cases.map(({ id, pillar, prompt }) => Object.freeze({ id, pillar, prompt })));

export function runNovaIntelligenceBenchmark() {
  const results = cases.map(({ id, pillar, run }) => {
    try {
      const passed = run() === true;
      return { id, pillar, status: passed ? "passed" : "failed" };
    } catch (error) {
      return { id, pillar, status: "error", error: String(error?.message || error).slice(0, 240) };
    }
  });
  const passed = results.filter((item) => item.status === "passed").length;
  const failed = results.length - passed;
  const byPillar = {};
  for (const item of results) {
    const group = byPillar[item.pillar] || { total: 0, passed: 0, failed: 0 };
    group.total += 1;
    if (item.status === "passed") group.passed += 1;
    else group.failed += 1;
    byPillar[item.pillar] = group;
  }
  return {
    benchmark: "plivex-nova-intelligence",
    version: 1,
    evaluation_type: "deterministic_capability_regression",
    total: results.length,
    passed,
    failed,
    score_percent: results.length ? Number((passed / results.length * 100).toFixed(1)) : 0,
    by_pillar: byPillar,
    results,
    caveat: "This benchmark validates deterministic routing, context planning, policy, forecast abstention and action safeguards. It does not measure live LLM answer quality, factual accuracy on customer data, or ChatGPT-level capability.",
  };
}

if (process.argv[1]?.endsWith("nova-intelligence-benchmark.mjs")) {
  const report = runNovaIntelligenceBenchmark();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.failed > 0) process.exitCode = 1;
}
