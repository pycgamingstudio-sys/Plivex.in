export function scheduleIssue(start, end, rules) {
  const month = value => {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
    return match ? Number(match[1]) * 12 + Number(match[2]) : NaN;
  };
  const distance = month(end) - month(start);
  if (!Number.isFinite(distance)) return "Choose both months in YYYY-MM format.";
  if (distance < 0) return "Last month cannot be before the first month.";
  if (distance >= 12) return "Choose up to 12 months, including the first and last month.";
  for (const side of ["employee", "employer"]) {
    for (const [name, line] of Object.entries(rules[side])) {
      let previous = 0;
      for (const band of line.bands) {
        const ceiling = Number(band.to);
        if (!Number.isFinite(ceiling) || ceiling <= previous) {
          return "Enter increasing gross limits for " + side + " " + name.replaceAll("_", " ") + ".";
        }
        previous = ceiling;
      }
    }
  }
  return "";
}
