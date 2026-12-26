import assert from "node:assert/strict";
import { test } from "node:test";
import { predicate } from "../testdata/host.mjs";

test("offers capture only for UI edits on a supported device", async () => {
  const decide = await predicate(import.meta.url);
  const show = (uiFiles, captureSources) =>
    decide({ changes: { uiFiles }, captureSources }).show;
  assert.equal(show(1, ["browser"]), true);
  assert.equal(show(0, ["browser"]), false);
  assert.equal(show(1, []), false);
});
