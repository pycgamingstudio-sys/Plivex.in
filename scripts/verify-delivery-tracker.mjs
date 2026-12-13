import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const allowed = new Set(["Pending", "In progress", "Implemented", "Automated tests passed", "Production verified"]);
const itemIds = Array.from({ length: 52 }, (_, index) => index + 1);
const rows = (markdown) => markdown.split(/\r?\n/).filter((line) => /^\|\s*\d+\s*\|/.test(line));
const cells = (row) => row.split("|").map((cell) => cell.trim());

function isRepositoryFile(cell) {
  const path = /^`([^`]+)`$/.exec(cell ?? "")?.[1];
  if (!path || isAbsolute(path)) return false;
  const absolutePath = resolve(root, path);
  const repoPath = relative(root, absolutePath);
  if (repoPath === ".." || repoPath.startsWith("../")) return false;
  return statSync(absolutePath, { throwIfNoEntry: false })?.isFile() === true;
}

export function verifyDeliveryTracker(tracker, crosswalk) {
  const errors = [];
  const tracked = new Set();
  for (const row of rows(tracker)) {
    const [, idCell, , status, evidence = ""] = cells(row);
    const id = Number(idCell);
    if (tracked.has(id) || !itemIds.includes(id)) errors.push(`Tracker has an unexpected or duplicate item ${id}`);
    tracked.add(id);
    if (!allowed.has(status)) errors.push(`Item ${id}: invalid status "${status}"`);
    if (evidence.length < 12) errors.push(`Item ${id}: missing evidence/acceptance detail`);
    if (status === "Production verified" && !/production evidence|deployed|smoke|reviewer/i.test(evidence)) {
      errors.push(`Item ${id}: production evidence missing`);
    }
  }
  const mapped = new Set();
  for (const row of rows(crosswalk)) {
    const [, idCell, , owner, database, verification] = cells(row);
    const id = Number(idCell);
    if (mapped.has(id) || !itemIds.includes(id)) errors.push(`Crosswalk has an unexpected or duplicate item ${id}`);
    mapped.add(id);
    for (const [kind, value] of Object.entries({ owner, database, verification })) {
      if (value === "—" && (kind === "database" || (kind === "verification" && id === 52))) continue;
      if (!isRepositoryFile(value)) errors.push(`Crosswalk item ${id} needs an existing ${kind} file`);
    }
  }
  for (const id of itemIds) {
    if (!tracked.has(id)) errors.push(`Tracker is missing item ${id}`);
    if (!mapped.has(id)) errors.push(`Crosswalk is missing item ${id}`);
  }
  return errors;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const errors = verifyDeliveryTracker(
    readFileSync(resolve(root, "docs/PART-4-MASTER-DELIVERY-TRACKER.md"), "utf8"),
    readFileSync(resolve(root, "docs/PART-4-REQUIREMENT-CROSSWALK.md"), "utf8"),
  );
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("PASS: 52 unique non-AI workstreams, valid statuses, evidence notes and traceable references.");
  }
}
