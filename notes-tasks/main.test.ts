import { test } from "vitest";
import { activate } from "../test/runtime";

test("notes-tasks activates with its shipped manifest", async () => {
  await activate("notes-tasks");
});
