import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyArchitectureBoundaries } from "./verify-architecture-boundaries.mjs";

function withFixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plivex-architecture-"));
  try {
    fs.mkdirSync(path.join(root, "src/global/core"), { recursive: true });
    fs.mkdirSync(path.join(root, "src/components"), { recursive: true });
    fs.mkdirSync(path.join(root, "supabase/functions/example"), { recursive: true });
    fs.mkdirSync(path.join(root, "supabase/functions/_shared"), { recursive: true });
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("architecture guard accepts inward-only pure foundation dependencies", () => {
  withFixture((root) => {
    fs.writeFileSync(path.join(root, "src/global/core/contract.js"), 'export const value = "ok";');
    fs.writeFileSync(path.join(root, "src/components/App.jsx"), 'import { value } from "../global/core/contract.js";');
    fs.writeFileSync(path.join(root, "supabase/functions/_shared/common.ts"), "export const shared = true;");
    fs.writeFileSync(path.join(root, "supabase/functions/example/index.ts"), 'import { shared } from "../_shared/common.ts";\nDeno.serve(() => new Response(String(shared))); ');

    const result = verifyArchitectureBoundaries({ root });
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
    assert.equal(result.scannedFrontendFiles, 2);
    assert.equal(result.scannedFunctionFiles, 2);
  });
});

test("architecture guard rejects UI dependencies from pure foundation modules", () => {
  withFixture((root) => {
    fs.writeFileSync(path.join(root, "src/global/core/contract.js"), 'import App from "../../components/App.jsx";');
    const result = verifyArchitectureBoundaries({ root });
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /pure domain foundation cannot depend/);
  });
});

test("architecture guard rejects runtime frontend imports from Edge Function source", () => {
  withFixture((root) => {
    fs.writeFileSync(path.join(root, "supabase/functions/_shared/secret.mjs"), "export const secret = true;");
    fs.writeFileSync(path.join(root, "src/global/core/contract.js"), 'import { secret } from "../../../supabase/functions/_shared/secret.mjs";');
    const result = verifyArchitectureBoundaries({ root });
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\\n"), /frontend must not import Supabase Edge Function source/);
  });
});

test("architecture guard rejects server-only credentials in browser source", () => {
  withFixture((root) => {
    fs.writeFileSync(path.join(root, "src/global/core/contract.js"), 'const key = { service_role: "server-only" };');
    const result = verifyArchitectureBoundaries({ root });
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /server-secret marker/);
  });
});

test("architecture guard prevents Edge Functions from importing frontend modules", () => {
  withFixture((root) => {
    fs.writeFileSync(path.join(root, "src/global/core/contract.js"), 'export const value = 1;');
    fs.writeFileSync(path.join(root, "supabase/functions/example/index.ts"), 'import value from "../../../src/global/core/contract.js";');
    const result = verifyArchitectureBoundaries({ root });
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /Edge Functions must not import browser application source/);
  });
});
