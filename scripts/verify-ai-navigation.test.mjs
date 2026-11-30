import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyAiNavigation } from "./verify-ai-navigation.mjs";

function fixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plivex-ai-nav-"));
  try {
    fs.mkdirSync(path.join(root, "docs/architecture"), { recursive: true });
    fs.mkdirSync(path.join(root, "src"), { recursive: true });
    fs.mkdirSync(path.join(root, "supabase/functions/example"), { recursive: true });
    fs.writeFileSync(path.join(root, "AGENTS.md"), "Main Workspace is active. Global Workspace RETIRED. Do not interpret src/global/ as retired.");
    for (const file of [
      "REPOSITORY-MAP.md", "MODULE-OWNERSHIP.md", "DEPENDENCY-MAP.md", "EDGE-FUNCTION-CATALOG.md",
      "DUPLICATE-REVIEW.md", "TESTING-GUIDE.md", "RETIRED-LEGACY.md", "WORKSPACE-LIFECYCLE.md", "AI-REFACTOR-PLAYBOOK.md",
    ]) fs.writeFileSync(path.join(root, "docs/architecture", file), "");
    fs.writeFileSync(path.join(root, "supabase/functions/example/index.ts"), "Deno.serve(() => new Response('ok'));");
    fs.writeFileSync(path.join(root, "docs/architecture/EDGE-FUNCTION-CATALOG.md"), "supabase/functions/example/index.ts");
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("AI navigation verifier accepts a complete map and resolvable local imports", () => {
  fixture((root) => {
    fs.writeFileSync(path.join(root, "src/helper.js"), "export const helper = true;");
    fs.writeFileSync(path.join(root, "src/main.js"), 'import { helper } from "./helper.js";');
    const result = verifyAiNavigation({ root });
    assert.equal(result.ok, true, result.errors.join("\n"));
    assert.equal(result.edgeEntrypoints, 1);
  });
});

test("AI navigation verifier catches broken local imports", () => {
  fixture((root) => {
    fs.writeFileSync(path.join(root, "src/main.js"), 'import "./missing.js";');
    const result = verifyAiNavigation({ root });
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /unresolved local import/);
  });
});

test("AI navigation verifier requires duplicate paths to be documented", () => {
  fixture((root) => {
    fs.writeFileSync(path.join(root, "src/a.js"), "export const same = true;");
    fs.writeFileSync(path.join(root, "src/b.js"), "export const same = true;");
    const result = verifyAiNavigation({ root });
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /Unreviewed exact duplicate path/);
  });
});
