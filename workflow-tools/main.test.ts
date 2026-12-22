import { test } from "vitest";
import { activate } from "../test/runtime";

test("workflow-tools activates with its shipped manifest", async () => {
  await activate("workflow-tools");
});
