export function normalizeNovaChartData(labels, values) {
  const source = Array.isArray(values) ? values.slice(0, 12) : [];
  const safeValues = source.map((value) => Number.isFinite(value) ? Math.max(0, value) : 0);
  const sourceLabels = Array.isArray(labels) ? labels : [];
  const safeLabels = safeValues.map((_, index) => String(sourceLabels[index] ?? `Period ${index + 1}`).slice(0, 32));
  return { labels: safeLabels, values: safeValues, max: safeValues.length ? Math.max(...safeValues) : 0 };
}

export function formatNovaChartLabel(label) {
  const value = String(label ?? "");
  const match = value.match(/^(\\d{4})-(\\d{2})$/);
  if (match) {
    const month = Number(match[2]);
    if (month >= 1 && month <= 12) {
      const shortMonth = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(Number(match[1]), month - 1, 1)));
      return `${shortMonth} '${match[1].slice(-2)}`;
    }
  }
  return value.length > 14 ? value.slice(0, 13) + "…" : value;
}

export function formatNovaChartValue(value) {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(Number.isFinite(value) ? value : 0);
}
