#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const RESOLVE_EXTENSIONS = [".js", ".jsx", ".mjs", ".ts", ".tsx", ".json", ".css", ".scss", ".svg"];
const REQUIRED_DOCS = [
  "docs/architecture/REPOSITORY-MAP.md",
  "docs/architecture/MODULE-OWNERSHIP.md",
  "docs/architecture/DEPENDENCY-MAP.md",
  "docs/architecture/EDGE-FUNCTION-CATALOG.md",
  "docs/architecture/DUPLICATE-REVIEW.md",
  "docs/architecture/TESTING-GUIDE.md",
  "docs/architecture/RETIRED-LEGACY.md",
  "docs/architecture/WORKSPACE-LIFECYCLE.md",
  "docs/architecture/AI-REFACTOR-PLAYBOOK.md",
];

function walk(root, directory, output = []) {
  if (!fs.existsSync(directory)) return output;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if ([".git", "node_modules", "dist", "coverage", ".wrangler", ".vercel"].includes(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(root, full, output);
    else if (entry.isFile()) output.push(path.relative(root, full).split(path.sep).join("/"));
  }
  return output;
}

function sourceImports(source) {
  const values = [];
  const patterns = [
    /^\s*(?:import|export)\s+(?:type\s+)?[^;]*?\s+from\s*["']([^"']+)["']/gm,
    /^\s*import\s*["']([^"']+)["']/gm,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) values.push(match[1]);
  }
  return [...new Set(values)];
}

function resolveCandidates(root, importer, specifier) {
  const clean = specifier.split(/[?#]/, 1)[0];
  let target;
  if (clean.startsWith("@/")) target = path.posix.join("src", clean.slice(2));
  else if (clean.startsWith(".")) target = path.posix.normalize(path.posix.join(path.posix.dirname(importer), clean));
  else return null;

  const candidates = [target];
  if (!path.posix.extname(target)) {
    for (const extension of RESOLVE_EXTENSIONS) candidates.push(target + extension);
    for (const extension of RESOLVE_EXTENSIONS) candidates.push(path.posix.join(target, "index" + extension));
  }
  return candidates.find((candidate) => fs.existsSync(path.join(root, candidate))) || null;
}

function gitBlobSha(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
}

export function verifyAiNavigation({ root = ROOT } = {}) {
  const errors = [];
  const allFiles = walk(root, root);
  const sourceFiles = allFiles.filter((file) =>
    (file.startsWith("src/") || file.startsWith("supabase/functions/"))
    && SOURCE_EXTENSIONS.has(path.posix.extname(file))
  );

  for (const required of REQUIRED_DOCS) {
    if (!fs.existsSync(path.join(root, required))) errors.push(`Missing AI navigation document: ${required}`);
  }

  const agentsPath = path.join(root, "AGENTS.md");
  if (!fs.existsSync(agentsPath)) errors.push("Missing root AGENTS.md");
  else {
    const agents = fs.readFileSync(agentsPath, "utf8");
    for (const required of ["Main Workspace", "RETIRED", "Do not interpret src/global/"]) {
      if (!agents.includes(required)) errors.push(`AGENTS.md is missing required workspace instruction: ${required}`);
    }
  }

  const edgeCatalogPath = path.join(root, "docs/architecture/EDGE-FUNCTION-CATALOG.md");
  const edgeCatalog = fs.existsSync(edgeCatalogPath) ? fs.readFileSync(edgeCatalogPath, "utf8") : "";
  const entrypoints = allFiles.filter((file) => /^supabase\/functions\/[^/]+\/index\.ts$/.test(file));
  for (const entrypoint of entrypoints) {
    const functionName = entrypoint.split("/")[2];
    if (!edgeCatalog.includes(`| \`${functionName}\` |`)) {
      errors.push(`Edge Function catalog is missing entrypoint: ${entrypoint}`);
    }
  }

  for (const file of sourceFiles) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    for (const specifier of sourceImports(source)) {
      const resolved = resolveCandidates(root, file, specifier);
      if ((specifier.startsWith("@/") || specifier.startsWith(".")) && !resolved) {
        errors.push(`${file}: unresolved local import ${specifier}`);
      }
    }
  }

  const duplicateDocPath = path.join(root, "docs/architecture/DUPLICATE-REVIEW.md");
  const duplicateDoc = fs.existsSync(duplicateDocPath) ? fs.readFileSync(duplicateDocPath, "utf8") : "";
  const hashes = new Map();
  for (const file of allFiles) {
    const sha = gitBlobSha(path.join(root, file));
    if (!hashes.has(sha)) hashes.set(sha, []);
    hashes.get(sha).push(file);
  }
  const duplicateGroups = [...hashes.values()].filter((group) => group.length > 1);
  for (const group of duplicateGroups) {
    for (const file of group) {
      if (!duplicateDoc.includes(file)) errors.push(`Unreviewed exact duplicate path; update DUPLICATE-REVIEW.md: ${file}`);
    }
  }

  return { ok: errors.length === 0, errors, scannedSourceFiles: sourceFiles.length, edgeEntrypoints: entrypoints.length, exactDuplicateGroups: duplicateGroups.length };
}

function main() {
  const result = verifyAiNavigation();
  if (!result.ok) {
    console.error("AI repository navigation verification failed:");
    for (const error of result.errors) console.error(` - ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(`AI repository navigation passed (${result.scannedSourceFiles} source files, ${result.edgeEntrypoints} Edge Function entrypoints, ${result.exactDuplicateGroups} exact duplicate groups reviewed).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
