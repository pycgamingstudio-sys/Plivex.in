import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../../lib/AuthContext.jsx", import.meta.url), "utf8");
const timer = source.split("const startupTimeout = window.setTimeout(() => {")[1].split("}, 15000)")[0];

test("slow auth cannot turn a protected deep link into a signed-out redirect", () => {
  for (const pathname of ["/workspace/import", "/platform/operations/sales-documents", "/"]) {
    const changes = [];
    runInNewContext("(() => {" + timer + "})()", {
      window: { location: { pathname } },
      setSlowWorkspaceStart: flag => changes.push(["waiting", flag]),
      setIsLoadingAuth: flag => changes.push(["auth", flag]),
      setIsLoadingPublicSettings: flag => changes.push(["public", flag]),
      setAuthChecked: flag => changes.push(["checked", flag])
    });
    assert.deepEqual(changes, pathname === "/" ? [["auth", false], ["public", false], ["checked", true]] : [["waiting", true]]);
  }
});
