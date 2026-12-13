import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyDeliveryTracker } from "./verify-delivery-tracker.mjs";

const read = (name) => readFileSync(new URL(`../docs/${name}.md`, import.meta.url), "utf8");
const tracker = read("PART-4-MASTER-DELIVERY-TRACKER");
const crosswalk = read("PART-4-REQUIREMENT-CROSSWALK");

test("all 52 workstreams have valid statuses and traceable owners, migrations and checks", () => {
  assert.deepEqual(verifyDeliveryTracker(tracker, crosswalk), []);
});

test("missing, duplicate and invalid crosswalk evidence fails delivery governance", () => {
  const row1 = crosswalk.match(/^\| 1 \|.*$/m)[0];
  const row2 = crosswalk.match(/^\| 2 \|.*$/m)[0];
  const broken = crosswalk.replace(row2, row1).replace("scripts/report-blueprint-baseline.mjs", "scripts");
  const errors = verifyDeliveryTracker(tracker, broken);
  assert.ok(errors.includes("Crosswalk has an unexpected or duplicate item 1"));
  assert.ok(errors.includes("Crosswalk is missing item 2"));
  assert.ok(errors.includes("Crosswalk item 1 needs an existing owner file"));
});

test("the draft candidate does not claim hosted production verification", () => {
  assert.doesNotMatch(tracker, /^\|\s*\d+\s*\|[^\n]*\|\s*Production verified\s*\|/m);
});
