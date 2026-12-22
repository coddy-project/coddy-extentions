import { readFile } from "node:fs/promises";

// A data URL rejects relative imports, just like the host's blob URL.
export async function load(testURL) {
  const source = await readFile(new URL("./main.js", testURL));
  return import("data:text/javascript;base64," + source.toString("base64"));
}
