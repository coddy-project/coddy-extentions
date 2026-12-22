import { test } from "vitest";
import { activate } from "../test/runtime";

test("hello activates with its shipped manifest", async () => {
  await activate("hello");
});
