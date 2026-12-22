import { URL } from "node:url";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import manifest from "./manifest.json";

test("Debug replaces the agent prompt but retains workspace rules", () => {
  const [mode] = manifest.contributes.modes;
  expect(mode).toMatchObject({ base: "agent", prompt: { inherit: false } });
  const prompt = readFileSync(new URL(mode.prompt.file, import.meta.url), "utf8");
  expect(prompt).toContain("Ask before editing");
  expect(prompt).toContain("{{.Rules}}");
});
