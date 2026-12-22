import { test } from "vitest";
import { activate } from "../test/runtime";

test("ocean-theme activates with its shipped manifest", async () => {
  await activate("ocean-theme");
});
