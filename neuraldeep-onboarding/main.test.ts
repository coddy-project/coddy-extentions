import { test, vi, expect } from "vitest";
import { activate } from "../test/runtime";
import { ExtensionRuntime } from "coddy-runtime";
import * as neuraldeepOnboarding from "./main.js";

test("neuraldeep-onboarding activates with its shipped manifest", async () => {
  const runtime = await activate("neuraldeep-onboarding");
  await vi.waitFor(() => expect(runtime.snapshot().menu).toHaveLength(1));
});

test("onboarding writes provider and model once, by name", async () => {
  let root: HTMLElement | null = null;
  const runtime = new ExtensionRuntime(
    vi.fn(),
    async () => neuraldeepOnboarding,
    vi.fn(),
    (panel) => {
      root = document.createElement("div");
      panel.mount(root, panel.api);
    },
  );
  const writes: unknown[] = [];
  await activate("neuraldeep-onboarding", runtime, writes);
  await vi.waitFor(() => expect(runtime.snapshot().menu).toHaveLength(1));
  runtime.snapshot().menu[0]!.onSelect();
  const input = root!.querySelector("input")! as HTMLInputElement;
  input.value = "sk-test";
  const create = [...root!.querySelectorAll("button")].find(
    (button) => button.textContent === "Create provider",
  )!;
  create.click();
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    provider: { name: "neuraldeep", type: "neuraldeep", api_key: "sk-test" },
    models: [{ model: "neuraldeep/qwen3.6-35b-a3b" }],
  });
  expect(JSON.stringify(writes[0])).not.toMatch(/providers\.\d/);
  root!.remove();
});
