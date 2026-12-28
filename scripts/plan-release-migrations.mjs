#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const identifier = /^\w[\w.-]{0,159}$/;
const versionFormat = /^\d{8,20}$/;

export function parseMigrationLedger(raw, statementDigests = new Map()) {
  const seen = new Set();
  const rows = raw.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/).map((line, index) => {
    const [version, name, ...extra] = line.split("|");
    if (!versionFormat.test(version) || (name !== "" && !identifier.test(name || "")) || extra.length || seen.has(version)) {
      throw new Error(`Invalid or duplicate migration metadata at line ${index + 1}.`);
    }
    seen.add(version);
    return { version, name, ...(statementDigests.get(version) ? { digest: statementDigests.get(version) } : {}) };
  });
  return rows.sort((a, b) => a.version.localeCompare(b.version));
}

function readSources(relativeDirectory, kind) {
  return readdirSync(join(root, relativeDirectory), { withFileTypes: true })
    .filter(entry => entry.isFile() && /^\d+_.+\.sql$/.test(entry.name))
    .map(({name:filename}) => {
      const [, version, name] = /^(\d+)_(.+)\.sql$/.exec(filename);
      const path = `${relativeDirectory}/${filename}`;
      const digest = createHash("sha256").update(readFileSync(join(root, path), "utf8").replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, "")).digest("hex");
      return { version, name, path, kind, digest };
    }).sort((a, b) => a.path.localeCompare(b.path));
}

// The old local formatting repair and the archived remote migration target the
// same three subscription ordering expressions. Their guards differ. Preserve
// them as a review pair only while all three sources match the reviewed SQL.
const orderingRepair = {
  path: "supabase/migrations/202610280004_fix_overlapping_subscription_tier_priority.sql",
  digest: "cee663930d7bad1b843b0d4bc873bf5e6cb638ac6a77a00c9661f149de7a910a",
  archive: "supabase/recovered_remote_migrations/20261028030245_prioritize_effective_subscription.sql",
  remoteVersion: "20261028030245",
  remoteName: "prioritize_effective_subscription",
  remoteDigest: "86bc33900d5b614bbdb773c4f99883be3d2975a8f7d0da9162141cb1f2932ad1",
};

function reviewedOrderingPair(source, sources, byVersion) {
  const pair = orderingRepair;
  if (source.path !== pair.path || source.digest !== pair.digest) return false;
  const remote = byVersion.get(pair.remoteVersion);
  return remote?.name === pair.remoteName && remote.digest === pair.remoteDigest &&
    sources.some(row => row.kind === "archive" && row.path === pair.archive &&
      row.version === remote.version && row.name === remote.name && row.digest === remote.digest);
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
  const byDigest = new Map(ledger.filter(row => row.digest).map(row => [row.digest, row]));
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
    if (applied?.name === source.name && !collidingVersions.has(source.version)) {
      if (applied.digest && source.digest && applied.digest !== source.digest) {
        return [{ ...source, reason: "version_sql_mismatch" }];
      }
      return [];
    }
    const exactSql = source.digest && byDigest.get(source.digest);
    if (exactSql && !applied && !collidingVersions.has(source.version)) return [];
    if (!applied && !collidingVersions.has(source.version) && reviewedOrderingPair(source, sources, byVersion)) {
      return [{ ...source, reason: "review_archived_alias", recordedVersion: orderingRepair.remoteVersion,
        archivePath: orderingRepair.archive }];
    }
    const alias = matchedAliases.get(source.path);
    const reason = collidingVersions.has(source.version) ? "version_collision" : applied ? "version_name_mismatch" :
      alias && byVersion.get(alias.remote_version)?.name === source.name ? "review_archived_alias" :
      appliedNames.has(source.name) ? "name_found_under_another_version" :
      lastVersion && source.version.localeCompare(lastVersion) < 0 ? "historical_version_missing" : "newer_than_ledger";
    return [{ ...source, reason }];
  });
  return { evidence: "Identity comparison only. Verify migration SQL equivalence, dependencies and a disposable restore before applying anything.",
    ledgerCount: ledger.length, candidateCount: candidates.length, collisions, applied: rows, candidates,
    exactSqlAliases: deployable.flatMap(source => {
      const match = source.digest && byDigest.get(source.digest);
      return match && match.version !== source.version && !byVersion.has(source.version)
        ? [{ path: source.path, recordedVersion: match.version }] : [];
    }) };
}

function main() {
  const [ledgerPath, digestPath, ...otherArgs] = process.argv.slice(2);
  if (!ledgerPath || otherArgs.length) throw new Error("Usage: node scripts/plan-release-migrations.mjs <migration-ledger.tsv> [statement-digests.tsv]");
  let ledgerText;
  try { ledgerText = readFileSync(ledgerPath,"utf8"); } catch { throw new Error("Could not read the migration metadata file."); }
  const digests = new Map();
  if (digestPath) {
    for (const line of readFileSync(digestPath, "utf8").trimEnd().split(/\r?\n/).filter(Boolean)) {
      const [version, digest, ...extra] = line.split("|");
      if (!versionFormat.test(version) || !/^[0-9a-f]{64}$/.test(digest) || extra.length || digests.has(version)) {
        throw new Error("Invalid migration statement digest metadata.");
      }
      digests.set(version, digest);
    }
  }
  const ledger = parseMigrationLedger(ledgerText, digests);
  const sources = [...readSources("supabase/migrations","migration"), ...readSources("supabase/recovered_remote_migrations","archive")];
  const manifest = JSON.parse(readFileSync(join(root,"supabase/recovered_remote_migrations/manifest.json"),"utf8"));
  const result = planReleaseMigrations({ ledger, sources, aliases: manifest.basename_matches });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { process.stderr.write(error.message + "\n"); process.exitCode = 1; }
}
