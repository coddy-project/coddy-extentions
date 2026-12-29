import assert from "node:assert/strict";
import { test } from "node:test";
import { controller } from "../testdata/host.mjs";

test("a failed agent leaves the active list and checks cannot go negative", async () => {
  const panel = await controller(import.meta.url);
  const emit = (type) =>
    panel.onEvent({
      type,
      turnId: 1,
      data: { agentId: "a", name: "Reviewer" },
    });
  emit("tool.started");
  emit("permission.requested");
  emit("agent.spawned");
  assert.equal(panel.render().children[1].text, "Agents: Reviewer");
  emit("agent.failed");
  emit("permission.resolved");
  emit("permission.resolved");
  assert.equal(panel.render().children[1].text, "Agents: idle");
  assert.equal(panel.render().children[0].text, "1 calls · 0 pending checks");
});

test("keeps the previous usage until a valid update", async () => {
  const panel = await controller(import.meta.url);
  for (const size of [100, 0, -1, NaN, undefined]) {
    panel.onEvent({ type: "usage.changed", data: { used: 50, size } });
    assert.equal(panel.render().children[1].value, 50);
  }
});

test("missing history invalidates observed agents, counters and usage", async () => {
  const panel = await controller(import.meta.url);
  const emit = (type) =>
    panel.onEvent({
      type,
      turnId: 2,
      data: { name: "Worker", agentId: "w", size: 100, used: 30 },
    });
  emit("agent.spawned");
  emit("tool.started");
  emit("permission.requested");
  emit("usage.changed");
  emit("history.gap");
  const rows = panel.render().children;
  assert.match(rows[0].text, /0 calls.*0 pending/);
  assert.match(rows[1].text, /unknown/);
  assert.match(rows[2].text, /incomplete/i);
  assert.doesNotMatch(JSON.stringify(rows), /Worker/);
  emit("agent.spawned");
  assert.match(panel.render().children[1].text, /Worker/);
});
