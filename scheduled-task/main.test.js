// @vitest-environment node
import { expect, test } from "vitest";
import { invoke } from "../test/backend.js";
import manifest from "./manifest.json";

test("The heartbeat acknowledges a ten-second schedule", async () => {
  expect(manifest.contributes.schedules[0]).toMatchObject({
    id: "heartbeat",
    interval_seconds: 10,
    timeout_seconds: 5,
  });
  const reply = await invoke(new URL(manifest.backend.entry, import.meta.url));
  expect(reply).toEqual({ ok: true });
});
