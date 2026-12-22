import { URL } from "node:url";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { activate } from "./main.js";

test("WASM demo renders the sum from the bundled module", async () => {
  const root = document.createElement("div");
  await activate({
    assets: { bytes: (path) => readFileSync(new URL(path, import.meta.url)) },
    ui: { registerPage: (page) => page.mount(root) },
  });
  expect(root.textContent).toBe("2 + 3 = 5");
});
