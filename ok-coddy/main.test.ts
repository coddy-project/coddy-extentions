import { test } from "vitest";
import { activate } from "../test/runtime";

test("ok-coddy activates with its shipped manifest", async () => {
  await activate("ok-coddy");
});
