import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("scheduler reports use a local messenger with no network access", async () => {
  const path = new URL("./manifest.json", import.meta.url);
  const manifest = JSON.parse(await readFile(path, "utf8"));
  assert.equal(manifest.api, 4);
  assert.deepEqual(manifest.backend, {
    type: "wazero",
    entry: "backend.wasm",
    abi: 1,
  });
  assert.deepEqual(manifest.permissions.sort(), [
    "channels.deliver",
    "channels.serve",
    "kv",
  ]);
  assert.deepEqual(manifest.contributes.channels, [
    { id: "local", driver: "messenger", features: { notice: true } },
  ]);
});
