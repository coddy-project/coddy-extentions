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
