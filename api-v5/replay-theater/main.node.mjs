import assert from "node:assert/strict";
import { test } from "node:test";
import { controller } from "../testdata/host.mjs";

test("publishes edits on completion and bounds navigation", async () => {
  const panel = await controller(import.meta.url);
  panel.onEvent({ type: "turn.started" });
  for (const patch of ["first", "second"])
    panel.onEvent({
      type: "file.editApplied",
      data: { path: "app.tsx", patch },
    });
  assert.match(panel.render().text, /Waiting/);
  panel.onEvent({ type: "turn.completed" });
  assert.equal(panel.render().children[1].text, "first");
  panel.onInput({ id: "next" });
  panel.onInput({ id: "next" });
  assert.equal(panel.render().children[1].text, "second");
  panel.onInput({ id: "prev" });
  assert.equal(panel.render().children[1].text, "first");
});
