#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS_ROOT = path.join(REPO_ROOT, "supabase", "migrations");
const ALLOWLIST_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "migration-version-allowlist.json");

function walk(directory, root, output = []) {
  if (!fs.existsSync(directory)) return output;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(fullPath, root, output);
    else if (entry.isFile() && entry.name.endsWith(".sql")) {
      output.push(path.relative(root, fullPath).split(path.sep).join("/"));
    }
  }
  return output;
}

export function verifyMigrationVersions({ root = REPO_ROOT, allowlist } = {}) {
  const migrationsRoot = path.join(root, "supabase", "migrations");
  const approved = allowlist ?? JSON.parse(fs.readFileSync(path.join(root, "scripts", "migration-version-allowlist.json"), "utf8"));
  const groups = new Map();

  for (const relativePath of walk(migrationsRoot, root)) {
    const filename = path.posix.basename(relativePath);
    const match = filename.match(/^(\d+)_.*\.sql$/);
    if (!match) continue;
    const version = match[1];
    const group = groups.get(version) ?? [];
    group.push(relativePath);
    groups.set(version, group);
  }

  const errors = [];
  const warnings = [];
  const duplicates = [...groups.entries()].filter(([, files]) => files.length > 1);

  for (const [version, files] of duplicates) {
    const expected = approved[version];
    const actual = [...files].sort();
    if (!Array.isArray(expected) || JSON.stringify([...expected].sort()) !== JSON.stringify(actual)) {
      errors.push(`Unapproved duplicate migration version ${version}: ${actual.join(", ")}`);
    } else {
      warnings.push(`Known legacy duplicate migration version ${version}: ${actual.join(", ")}. Reconcile before applying either file.`);
    }
  }

  for (const version of Object.keys(approved)) {
    if (!groups.has(version) || groups.get(version).length < 2) {
      errors.push(`Stale migration collision allowlist entry ${version}; remove it after verifying the historical reconciliation.`);
    }
  }

  return { ok: errors.length === 0, errors, warnings, migrationFiles: [...groups.values()].reduce((sum, files) => sum + files.length, 0), duplicateVersions: duplicates.length };
}

function main() {
  const result = verifyMigrationVersions();
  for (const warning of result.warnings) console.warn(`WARNING: ${warning}`);
  if (!result.ok) {
    console.error("Migration version uniqueness check failed:");
    for (const error of result.errors) console.error(` - ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Migration version guard passed (${result.migrationFiles} files, ${result.duplicateVersions} documented legacy collision).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
