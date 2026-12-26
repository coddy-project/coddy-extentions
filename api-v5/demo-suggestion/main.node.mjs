import assert from "node:assert/strict";
import { test } from "node:test";
import { predicate } from "../testdata/host.mjs";

test("suggests the missing package only when browser recording is available", async () => {
  const decide = await predicate(import.meta.url);
  const facts = {
    targetState: "absent",
    changes: { uiFiles: 1 },
    captureSources: ["browser"],
  };
  assert.equal(decide(facts).show, true);
  assert.equal(decide({ ...facts, targetState: "enabled" }).show, false);
  assert.equal(decide({ ...facts, captureSources: [] }).show, false);
});
