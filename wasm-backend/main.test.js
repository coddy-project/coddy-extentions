// @vitest-environment node
import { expect, test } from "vitest";
import { invoke } from "../test/backend.js";
import manifest from "./manifest.json";

test("Review exposes the read-only demo tool and its WASM reply", async () => {
  expect(manifest.contributes.modes[0].tools).toEqual(["demo_echo"]);
  expect(manifest.contributes.tools[0]).toMatchObject({
    name: "demo_echo",
    effect: "read",
  });
  const reply = await invoke(new URL(manifest.backend.entry, import.meta.url));
  expect(reply).toEqual({ content: "hello from wasm", data: { ok: true } });
});
