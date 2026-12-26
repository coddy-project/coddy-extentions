import assert from "node:assert/strict";
import { test } from "node:test";
import { controller } from "../testdata/host.mjs";

test("only open tasks offer a reply draft", async () => {
  const panel = await controller(import.meta.url);
  const [title, input] = panel.render({
    storage: { value: ["Choose name"] },
  }).children;
  assert.equal(title.text, "#1 Choose name");
  assert.equal(input.draft, true);
  assert.equal(input.action, "reply-0");
  assert.deepEqual(panel.render({ storage: { value: [] } }).children, [
    { text: "No open tasks" },
  ]);
});
