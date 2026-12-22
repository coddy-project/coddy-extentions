import { test } from "vitest";
import { activate } from "../test/runtime";

test("theme-lab activates with its shipped manifest", async () => {
  await activate("theme-lab");
});
