#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const PURE_FOUNDATION_ROOTS = [
  "src/global/core",
  "src/global/countries",
  "src/global/money",
];
const FORBIDDEN_FOUNDATION_TARGETS = [
  /^src\/(?:components|pages|hooks|api|infrastructure)\//,
  /^src\/App\.jsx$/,
  /^src\/lib\//,
];
const FORBIDDEN_FRONTEND_SPECIFIERS = [
  /^supabase\/functions\//,
  /^\.\.\/supabase\/functions\//,
  /^@\/\.\.\/supabase\/functions\//,
];
const SECRET_PATTERNS = [
  /(?:import\.meta\.env|process\.env)\.[A-Z0-9_]*(?:SERVICE_ROLE_KEY|SECRET_KEY)/,
  /service_role\s*[:=]/i,
];

function walk(directory, output = []) {
  if (!fs.existsSync(directory)) return output;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(fullPath, output);
    else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) output.push(fullPath);
  }
  return output;
}

function toRepoPath(root, filePath) {
  return path.relative(root, filePath).split(path.sep).join("/");
}

function importsFrom(source) {
  const values = [];
  const staticImport = /\b(?:import|export)\s+(?:type\s+)?(?:[^;\n]*?\s+from\s+)?["']([^"']+)["']/g;
  const dynamicImport = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const expression of [staticImport, dynamicImport]) {
    for (const match of source.matchAll(expression)) values.push(match[1]);
  }
  return [...new Set(values)];
}

function resolveRepoTarget(root, importer, specifier) {
  if (specifier.startsWith("@/")) return path.posix.normalize(`src/${specifier.slice(2)}`);
  if (specifier.startsWith(".")) {
    return toRepoPath(root, path.resolve(path.dirname(importer), specifier));
  }
  return null;
}

export function verifyArchitectureBoundaries({ root = REPO_ROOT } = {}) {
  const errors = [];
  const sourceFiles = walk(path.join(root, "src"));
  const functionFiles = walk(path.join(root, "supabase", "functions"));

  for (const file of sourceFiles) {
    const repoPath = toRepoPath(root, file);
    const source = fs.readFileSync(file, "utf8");

    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(source)) errors.push(`${repoPath}: frontend source contains a server-secret marker (${pattern}).`);
    }

    for (const specifier of importsFrom(source)) {
      if (FORBIDDEN_FRONTEND_SPECIFIERS.some((pattern) => pattern.test(specifier))) {
        errors.push(`${repoPath}: frontend must not import a Supabase Edge Function source module (${specifier}).`);
      }

      const target = resolveRepoTarget(root, file, specifier);
      if (target?.startsWith("supabase/functions/")) {
        errors.push(`${repoPath}: frontend must not import Supabase Edge Function source (${specifier}).`);
      }
      if (!target) continue;

      if (
        PURE_FOUNDATION_ROOTS.some((directory) => repoPath.startsWith(`${directory}/`))
        && FORBIDDEN_FOUNDATION_TARGETS.some((pattern) => pattern.test(target))
      ) {
        errors.push(`${repoPath}: pure domain foundation cannot depend on application/transport layer (${specifier}).`);
      }
    }
  }

  for (const file of functionFiles) {
    const repoPath = toRepoPath(root, file);
    const source = fs.readFileSync(file, "utf8");
    for (const specifier of importsFrom(source)) {
      const target = resolveRepoTarget(root, file, specifier);
      if (target?.startsWith("supabase/functions/")) {
        errors.push(`${repoPath}: frontend must not import Supabase Edge Function source (${specifier}).`);
      }
      if (target?.startsWith("src/")) {
        errors.push(`${repoPath}: Edge Functions must not import browser application source (${specifier}).`);
      }
    }
  }

  return { ok: errors.length === 0, errors, scannedFrontendFiles: sourceFiles.length, scannedFunctionFiles: functionFiles.length };
}

function main() {
  const result = verifyArchitectureBoundaries();
  if (!result.ok) {
    console.error("Architecture boundary verification failed:");
    for (const error of result.errors) console.error(` - ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `Architecture boundaries passed (${result.scannedFrontendFiles} frontend files, ${result.scannedFunctionFiles} Edge Function/shared files).`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
