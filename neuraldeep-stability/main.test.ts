import { test } from "vitest";
import { activate } from "../test/runtime";

test("neuraldeep-stability activates with its shipped manifest", async () => {
  await activate("neuraldeep-stability");
});
