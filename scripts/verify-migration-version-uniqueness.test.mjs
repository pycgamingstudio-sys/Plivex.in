import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyMigrationVersions } from "./verify-migration-version-uniqueness.mjs";

function fixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plivex-migrations-"));
  fs.mkdirSync(path.join(root, "supabase/migrations"), { recursive: true });
  try { run(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test("migration guard accepts unique version identifiers", () => {
  fixture((root) => {
    fs.writeFileSync(path.join(root, "supabase/migrations/202701010001_first.sql"), "select 1;");
    fs.writeFileSync(path.join(root, "supabase/migrations/202701010002_second.sql"), "select 2;");
    const result = verifyMigrationVersions({ root, allowlist: {} });
    assert.equal(result.ok, true);
    assert.equal(result.duplicateVersions, 0);
  });
});

test("migration guard reports an exact documented legacy collision without hiding it", () => {
  fixture((root) => {
    const first = "supabase/migrations/202701010001_first.sql";
    const second = "supabase/migrations/202701010001_second.sql";
    for (const file of [first, second]) fs.writeFileSync(path.join(root, file), "select 1;");
    const result = verifyMigrationVersions({ root, allowlist: { "202701010001": [second, first] } });
    assert.equal(result.ok, true);
    assert.equal(result.duplicateVersions, 1);
    assert.match(result.warnings[0], /Reconcile before applying/);
  });
});

test("migration guard rejects a new unapproved collision", () => {
  fixture((root) => {
    fs.writeFileSync(path.join(root, "supabase/migrations/202701010001_first.sql"), "select 1;");
    fs.writeFileSync(path.join(root, "supabase/migrations/202701010001_second.sql"), "select 2;");
    const result = verifyMigrationVersions({ root, allowlist: {} });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /Unapproved duplicate migration version/);
  });
});

test("migration guard rejects stale allowlist entries", () => {
  fixture((root) => {
    fs.writeFileSync(path.join(root, "supabase/migrations/202701010001_first.sql"), "select 1;");
    const result = verifyMigrationVersions({ root, allowlist: { "202701010001": ["supabase/migrations/202701010001_first.sql"] } });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /Stale migration collision allowlist/);
  });
});
