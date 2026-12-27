import assert from "node:assert/strict";
import { test } from "node:test";
import { controller } from "../testdata/host.mjs";

test("publishes edits on completion and bounds navigation", async () => {
  const panel = await controller(import.meta.url);
  panel.onEvent({ turnId: 1, type: "turn.started" });
  for (const patch of ["first", "second"])
    panel.onEvent({
      turnId: 1,
      type: "file.editApplied",
      data: { path: "app.tsx", patch },
    });
  assert.match(panel.render().text, /Waiting/);
  panel.onEvent({ turnId: 1, type: "turn.completed" });
  assert.equal(panel.render().children[1].text, "first");
  panel.onInput({ id: "next" });
  panel.onInput({ id: "next" });
  assert.equal(panel.render().children[1].text, "second");
  panel.onInput({ id: "prev" });
  assert.equal(panel.render().children[1].text, "first");
});

test("renders paths and patches without bidi or terminal controls", async () => {
  const panel = await controller(import.meta.url);
  panel.onEvent({ turnId: 1, type: "turn.started" });
  panel.onEvent({
    turnId: 1,
    type: "file.editApplied",
    data: { path: "a\u202eb\n", patch: "+ \x1bhello\n" },
  });
  panel.onEvent({ turnId: 1, type: "turn.completed" });
  assert.equal(panel.render().children[0].text, "1 / 1  a b ");
  assert.equal(panel.render().children[1].text, "+  hello\n");
});

test("a missed turn start cannot mix edits from different turns", async () => {
  const panel = await controller(import.meta.url);
  const emit = (turnId, type, path) =>
    panel.onEvent({ turnId, type, data: { path } });
  emit(1, "turn.started");
  emit(1, "file.editApplied", "first.go");
  emit(1, "turn.completed");
  emit(2, "file.editApplied", "second.go");
  emit(2, "turn.completed");
  assert.match(panel.render().text, /incomplete/i);
  emit(3, "turn.started");
  emit(3, "file.editApplied", "third.go");
  emit(3, "turn.completed");
  assert.equal(panel.render().children[0].text, "1 / 1  third.go");
});

test("an evicted edit inside a turn invalidates the entire replay", async () => {
  const panel = await controller(import.meta.url);
  const emit = (type) =>
    panel.onEvent({ type, turnId: 3, data: { path: "later.go" } });
  emit("turn.started");
  emit("history.gap");
  emit("file.editApplied");
  emit("turn.completed");
  assert.match(panel.render().text, /incomplete/i);
});
