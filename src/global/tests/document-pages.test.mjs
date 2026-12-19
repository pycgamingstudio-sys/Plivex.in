import { test } from "node:test";
import assert from "node:assert/strict";
import { renderDocumentPages } from "../../lib/documentPages.js";

for (const height of [700, 1123, 2400, 6000]) {
  test("Single A4 sheet fits the entire document at height " + height, async () => {
    const images = [];
    const pdf = {
      internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
      addImage: (...args) => images.push(args),
    };
    const source = { offsetWidth: 794, scrollHeight: height };
    await renderDocumentPages(pdf, source, async (_, options) => {
      if (height <= 1123) assert.equal(options.scale, 3);
      assert.equal(options.height, undefined);
      return { width: 794 * options.scale, height: height * options.scale, toDataURL: type => type };
    });
    assert.equal(images.length, 1);
    const [mime, , x, y, w, h] = images[0];
    assert.equal(mime, "image/png");
    assert.ok(x >= 3.99 && x + w <= 206.01 && y >= 4 && y + h <= 286.01);
    assert.ok(Math.abs(w / h - 794 / height) < 1e-9);
  });
}
