import test from "node:test";
import assert from "node:assert/strict";
import { extractImportSpecifiers } from "./architecture-import-parser.mjs";

test("AST parser ignores import-like comments and strings", () => {
  const source = [
    '// import UI from "../../components/App.jsx";',
    'const example = "ordinary string";',
    "export const value = true;",
  ].join("\n");
  assert.deepEqual(extractImportSpecifiers(source, "sample.js"), []);
});

test("AST parser captures static, re-export, type, dynamic and require imports", () => {
  const source = [
    'import { value } from "./value.js";',
    'export { other } from "./other.js";',
    'import type { Props } from "./types";',
    'const lazy = import("./lazy.js");',
    'import legacy = require("./legacy.js");',
  ].join("\n");
  assert.deepEqual(extractImportSpecifiers(source, "sample.ts"), ["./value.js", "./other.js", "./types", "./lazy.js", "./legacy.js"]);
});
