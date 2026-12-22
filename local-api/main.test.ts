import { test } from "vitest";
import { activate } from "../test/runtime";

test("local-api activates with its shipped manifest", async () => {
  await activate("local-api");
});
