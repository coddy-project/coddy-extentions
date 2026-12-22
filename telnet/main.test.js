// @vitest-environment node
import { expect, test } from "vitest";
import { invoke } from "../test/backend.js";
import manifest from "./manifest.json";

test("The local channel asks Coddy to prompt for each line", async () => {
  expect(manifest.contributes.channels).toEqual([
    { id: "local", driver: "telnet", listen: "127.0.0.1:2323" },
  ]);
  const reply = await invoke(new URL(manifest.backend.entry, import.meta.url));
  expect(reply).toEqual({ prompt: true });
});
