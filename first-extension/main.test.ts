import { test } from "vitest";
import { activate } from "../test/runtime";

test("first-extension activates with its shipped manifest", async () => {
  await activate("first-extension");
});
