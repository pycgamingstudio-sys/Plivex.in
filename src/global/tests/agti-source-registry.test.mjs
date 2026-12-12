import test from "node:test";
import assert from "node:assert/strict";
import { AGTI_OFFICIAL_SOURCES } from "../tax/agti-source-registry.js";

test("AGTI watchlist covers all seven supported countries", () => {
  const countries = new Set(AGTI_OFFICIAL_SOURCES.map((source) => source.countryCode));
  assert.deepEqual([...countries].sort(), ["AE", "AU", "CA", "GB", "IN", "SG", "US"]);
  assert.equal(AGTI_OFFICIAL_SOURCES.length, 14);
});

test("every source has a unique key, HTTPS URL and explicit authority/coverage", () => {
  const keys = AGTI_OFFICIAL_SOURCES.map((source) => source.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const source of AGTI_OFFICIAL_SOURCES) {
    const url = new URL(source.url);
    assert.equal(url.protocol, "https:");
    assert.ok(source.authority.length > 2);
    assert.ok(source.coverage.length > 20);
  }
});

test("India CBIC source uses the currently reachable official GST portal", () => {
  const source = AGTI_OFFICIAL_SOURCES.find((item) => item.key === "IN-CBIC-TAX-INFO");
  assert.ok(source);
  assert.equal(source.url, "https://cbic-gst.gov.in/");
  assert.match(source.authority, /Central Board of Indirect Taxes and Customs/);
});

test("federal-only US and Canada coverage limitations are explicit", () => {
  assert.match(AGTI_OFFICIAL_SOURCES.find((source) => source.key === "US-IRS-NEWSROOM").coverage, /state and local/);
  assert.match(AGTI_OFFICIAL_SOURCES.find((source) => source.key === "CA-CRA-GST-HST").coverage, /province\/territory/);
});
