import test from "node:test";
import assert from "node:assert/strict";
import { AGTI_OFFICIAL_SOURCES } from "../src/global/tax/agti-source-registry.js";

test("AGTI watchlist includes all seven supported countries", () => {
  const countries = new Set(AGTI_OFFICIAL_SOURCES.map((source) => source.countryCode));
  assert.deepEqual([...countries].sort(), ["AE", "AU", "CA", "GB", "IN", "SG", "US"]);
});

test("every watchlist entry has a unique key and HTTPS official source", () => {
  const keys = AGTI_OFFICIAL_SOURCES.map((source) => source.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const source of AGTI_OFFICIAL_SOURCES) {
    const url = new URL(source.url);
    assert.equal(url.protocol, "https:");
    assert.ok(source.authority.length > 2);
    assert.ok(source.coverage.length > 20);
  }
});

test("US and province-based coverage limitations are explicit", () => {
  assert.ok(AGTI_OFFICIAL_SOURCES.find((source) => source.key === "US-IRS-NEWSROOM").coverage.includes("state or local"));
  assert.ok(AGTI_OFFICIAL_SOURCES.find((source) => source.key === "CA-CRA-GST-HST").coverage.includes("province/territory"));
});
