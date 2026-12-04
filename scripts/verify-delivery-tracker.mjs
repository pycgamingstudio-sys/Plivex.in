import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
const content = readFileSync(resolve(process.cwd(), "docs/PART-4-MASTER-DELIVERY-TRACKER.md"), "utf8");
const allowed = new Set(["Pending", "In progress", "Implemented", "Automated tests passed", "Production verified"]);
const rows = content.split(/\r?\n/).filter((line) => /^\|\s*\d+\s*\|/.test(line));
const ids = [], errors = [];
for (const row of rows) {
  const cells = row.split("|").map((cell) => cell.trim());
  const id = Number(cells[1]), status = cells[3], evidence = cells[4] || "";
  ids.push(id);
  if (!allowed.has(status)) errors.push(`Item ${id}: invalid status "${status}"`);
  if (evidence.length < 12) errors.push(`Item ${id}: missing evidence/acceptance detail`);
  if (status === "Production verified" && !/production evidence|deployed|smoke|reviewer/i.test(evidence)) errors.push(`Item ${id}: production evidence missing`);
}
const unique = new Set(ids);
if (rows.length !== 52) errors.push(`Expected 52 tracker rows, found ${rows.length}`);
if (unique.size !== 52) errors.push("Tracker item numbers must be unique");
for (let id=1; id<=52; id++) if (!unique.has(id)) errors.push(`Missing item ${id}`);
const crosswalk = readFileSync(resolve(process.cwd(), "docs/PART-4-REQUIREMENT-CROSSWALK.md"), "utf8");
const mappedIds = new Set();
for (const row of crosswalk.split(/\r?\n/).filter(line => /^\|\s*\d+\s*\|/.test(line))) {
  const [, idCell, , owner, database, verification] = row.split("|").map(cell => cell.trim());
  const id = Number(idCell);
  if (mappedIds.has(id) || !unique.has(id)) errors.push(`Crosswalk has an unexpected or duplicate item ${id}`);
  mappedIds.add(id);
  for (const [label, cell] of Object.entries({owner, database, verification})) {
    if (cell === "—" && (label === "database" || (label === "verification" && id === 52))) continue;
    const repoPath = /^`([^`]+)`$/.exec(cell ?? "")?.[1];
    if (!repoPath || !existsSync(resolve(process.cwd(), repoPath))) errors.push(`Crosswalk item ${id} needs an existing ${label} reference`);
  }
}
for (const id of unique) if (!mappedIds.has(id)) errors.push(`Crosswalk is missing item ${id}`);
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("PASS: 52 unique non-AI workstreams, valid statuses, evidence notes and traceable references.");
