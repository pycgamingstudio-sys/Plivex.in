const clampPercent = value => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? Math.min(300, Math.max(-100, number)) : 0;
};

const adjust = (value, percent) => value == null
  ? null
  : Number((Number(value) * (1 + clampPercent(percent) / 100)).toFixed(4));

export function applyCashflowScenario(rows = [], scenario = null, targets = []) {
  const targetIndex = new Map(targets.map(target => [
    String(target.month).slice(0, 10) + ":" + String(target.currency_code).toUpperCase(),
    Number(target.target_net),
  ]));

  return rows.map(row => {
    const receivables = adjust(row.expected_receivables, scenario?.receivables_adjustment_pct);
    const payables = adjust(row.expected_payables, scenario?.payables_adjustment_pct);
    const expenses = adjust(row.projected_expenses, scenario?.expenses_adjustment_pct);
    const projectedNet = expenses == null || receivables == null || payables == null
      ? null
      : Number((receivables - payables - expenses).toFixed(4));
    const targetKey = String(row.month).slice(0, 10) + ":" + String(row.currency).toUpperCase();
    const targetNet = targetIndex.has(targetKey) ? targetIndex.get(targetKey) : null;

    return {
      ...row,
      scenario_expected_receivables: receivables,
      scenario_expected_payables: payables,
      scenario_projected_expenses: expenses,
      scenario_projected_net: projectedNet,
      target_net: targetNet,
      target_variance: projectedNet == null || targetNet == null
        ? null
        : Number((projectedNet - targetNet).toFixed(4)),
    };
  });
}
