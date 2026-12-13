#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const identifier = /^\w[\w.-]{0,159}$/;
const versionFormat = /^\d{8,20}$/;

export function parseMigrationLedger(raw) {
  const seen = new Set();
  const rows = raw.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/).map((line, index) => {
    const [version, name, ...extra] = line.split("|");
    if (!versionFormat.test(version) || (name !== "" && !identifier.test(name || "")) || extra.length || seen.has(version)) {
      throw new Error(`Invalid or duplicate migration metadata at line ${index + 1}.`);
    }
    seen.add(version);
    return { version, name };
  });
  return rows.sort((a, b) => a.version.localeCompare(b.version));
}

function readSources(relativeDirectory, kind) {
  return readdirSync(join(root, relativeDirectory), { withFileTypes: true })
    .filter(entry => entry.isFile() && /^\d+_.+\.sql$/.test(entry.name))
    .map(({name:filename}) => {
      const [, version, name] = /^(\d+)_(.+)\.sql$/.exec(filename);
      return { version, name, path: `${relativeDirectory}/${filename}`, kind };
    }).sort((a, b) => a.path.localeCompare(b.path));
}

export function planReleaseMigrations({ ledger, sources, aliases = [] }) {
  const byVersion = new Map(ledger.map(row => [row.version, row]));
  const deployable = sources.filter(source => source.kind === "migration");
  const grouped = new Map();
  for (const source of deployable) {
    const group = grouped.get(source.version) || [];
    group.push(source);
    grouped.set(source.version, group);
  }
  const lastVersion = ledger.at(-1)?.version;
  const collisions = [...grouped].filter(([, group]) => group.length > 1).map(([version, group]) => ({
    version, recordedName: byVersion.get(version)?.name ?? null, files: group.map(source => source.path),
  }));
  const collidingVersions = new Set(collisions.map(item => item.version));
  const rows = ledger.map(row => {
    const direct = sources.filter(source => source.version === row.version && source.name === row.name);
    const recordedAlias = aliases.find(alias => alias.remote_version === row.version && alias.name === row.name);
    const candidates = direct.length ? direct : sources.filter(source => source.name === row.name);
    const status = direct.length === 1 ? "exact_identity" : direct.length > 1 ? "multiple_sources" :
      recordedAlias ? (recordedAlias.normalized_sql_match === true ? "archived_equivalence" : "archived_drift") :
      candidates.length ? "basename_only" : "unmapped";
    return { ...row, status, sourcePaths: candidates.map(source => source.path), recordedAlias: recordedAlias?.local_path ?? null };
  });
  const matchedAliases = new Map(aliases.map(alias => [alias.local_path, alias]));
  const appliedNames = new Set(ledger.map(row => row.name).filter(Boolean));
  const candidates = deployable.flatMap(source => {
    const applied = byVersion.get(source.version);
    if (applied?.name === source.name && !collidingVersions.has(source.version)) return [];
    const alias = matchedAliases.get(source.path);
    const reason = collidingVersions.has(source.version) ? "version_collision" : applied ? "version_name_mismatch" :
      alias && byVersion.get(alias.remote_version)?.name === source.name ? "review_archived_alias" :
      appliedNames.has(source.name) ? "name_found_under_another_version" :
      lastVersion && source.version.localeCompare(lastVersion) < 0 ? "historical_version_missing" : "newer_than_ledger";
    return [{ ...source, reason }];
  });
  return { evidence: "Identity comparison only. Verify migration SQL equivalence, dependencies and a disposable restore before applying anything.",
    ledgerCount: ledger.length, candidateCount: candidates.length, collisions, applied: rows, candidates };
}

function main() {
  const [ledgerPath, ...otherArgs] = process.argv.slice(2);
  if (!ledgerPath || otherArgs.length) throw new Error("Usage: node scripts/plan-release-migrations.mjs <migration-ledger.tsv>");
  let ledgerText;
  try { ledgerText = readFileSync(ledgerPath,"utf8"); } catch { throw new Error("Could not read the migration metadata file."); }
  const ledger = parseMigrationLedger(ledgerText);
  const sources = [...readSources("supabase/migrations","migration"), ...readSources("supabase/recovered_remote_migrations","archive")];
  const manifest = JSON.parse(readFileSync(join(root,"supabase/recovered_remote_migrations/manifest.json"),"utf8"));
  const result = planReleaseMigrations({ ledger, sources, aliases: manifest.basename_matches });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { process.stderr.write(error.message + "\n"); process.exitCode = 1; }
}
