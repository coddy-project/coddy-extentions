import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("registers the workspace aliases and removes the namespace on disposal", () => {
  let removed = false;
  const dispose = activate({
    namespaces: {
      register(name, entries) {
        assert.equal(name, "foxxycode");
        for (const method of [
          "current",
          "listRecent",
          "pickFolder",
          "relativize",
          "lastSession",
          "open",
        ]) {
          assert.deepEqual(entries["workspace." + method], {
            alias: "coddy.workspace." + method,
          });
        }
        assert.deepEqual(entries["crypto.sha256"], { wasm: "sha256" });
        assert.equal(Object.keys(entries).length, 7);
        return {
          remove() {
            removed = true;
          },
        };
      },
    },
  });
  dispose();
  assert.equal(removed, true);
});
