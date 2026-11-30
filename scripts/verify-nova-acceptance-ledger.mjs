import { readFileSync } from "node:fs";

const EXPECTED_ITEMS = new Set([9,13,14,15,17,19,20,22,23,24,25,27,28,29,32,33,34,36,37,38,39]);
const VALID_STATES = new Set(["PASS","PARTIAL","BLOCKED"]);

export function verifyNovaAcceptanceLedger(markdown) {
  const errors = [];
  const tracker = markdown.split("## 21-item tracker")[1]?.split("## Evidence snapshot")[0] || "";
  const completion = markdown.split("## Completion record")[1]?.split("## Final release gate")[0] || "";
  const rows = tracker.split(/\r?\n/).filter((line) => /^\|\s*\d+\s*\|\s*#\d+\b/.test(line));
  const seen = new Set();

  for (const line of rows) {
    const cells = line.split("|").map((cell) => cell.trim()).filter((_, index, all) => index !== 0 && index !== all.length - 1);
    const itemNumber = Number(cells[0]);
    const originalMatch = (cells[1] || "").match(/^#(\\d+)\\b/);
    const originalNumber = Number(originalMatch?.[1]);
    const state = (cells[3] || "").split(/\s|—|-/)[0].toUpperCase();
    if (!EXPECTED_ITEMS.has(originalNumber)) errors.push(`Unexpected original item #${originalNumber}`);
    if (seen.has(originalNumber)) errors.push(`Duplicate original item #${originalNumber}`);
    seen.add(originalNumber);
    if (!Number.isInteger(itemNumber) || itemNumber < 1 || itemNumber > 21) errors.push(`Invalid tracker row number for #${originalNumber}`);
    if (!VALID_STATES.has(state)) errors.push(`Invalid state "${state}" for #${originalNumber}`);
    if (state === "PASS") {
      const evidenceRow = completion.split(/\r?\n/).find((candidate) => new RegExp(`^\\|\\s*${itemNumber}\\s*\\|`).test(candidate));
      if (!evidenceRow || /pending/i.test(evidenceRow) || evidenceRow.split("|").filter(Boolean).map((cell) => cell.trim()).slice(1,4).some((cell) => !cell || /pending|tbd|n\/a/i.test(cell))) {
        errors.push(`PASS for #${originalNumber} requires CI, runtime evidence and reviewer in Completion record`);
      }
    }
  }
  for (const item of EXPECTED_ITEMS) if (!seen.has(item)) errors.push(`Missing original item #${item}`);
  if (rows.length !== 21) errors.push(`Expected exactly 21 tracker rows; found ${rows.length}`);
  if (!markdown.includes("all 21 rows are PASS")) errors.push("Final release gate wording is missing");
  return { ok: errors.length === 0, errors, count: rows.length };
}

if (process.argv[1]?.endsWith("verify-nova-acceptance-ledger.mjs")) {
  const path = new URL("../docs/PLIVEX-NOVA-FINAL-COMPLETE-21-ACCEPTANCE.md", import.meta.url);
  const result = verifyNovaAcceptanceLedger(readFileSync(path, "utf8"));
  if (!result.ok) {
    process.stderr.write(result.errors.join("\n") + "\n");
    process.exitCode = 1;
  } else {
    process.stdout.write(`Nova acceptance ledger valid: ${result.count}/21 uniquely tracked.\n`);
  }
}
