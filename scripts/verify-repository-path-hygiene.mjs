import { execFileSync } from "node:child_process";

const trackedPaths = execFileSync("git", ["ls-files", "-z"], {
  encoding: "utf8",
})
  .split("\\0")
  .filter(Boolean);

// These names are malformed exports of source/public paths, not valid app inputs.
// Keep this rule deliberately narrow: legitimate files and generated artifacts
// elsewhere in the repository are not classified as disposable by this check.
const orphanedPathSnapshots = trackedPaths.filter((path) =>
  /^(?:src|public)@@/.test(path),
);

if (orphanedPathSnapshots.length > 0) {
  console.error("Repository hygiene failed: malformed root-level path snapshots found:");
  for (const path of orphanedPathSnapshots) console.error(` - ${path}`);
  process.exitCode = 1;
} else {
  console.log("PASS: no malformed root-level src@@ or public@@ snapshots are tracked.");
}
