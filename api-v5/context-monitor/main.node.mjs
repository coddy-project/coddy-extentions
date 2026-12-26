import assert from "node:assert/strict";
import { test } from "node:test";
import { controller } from "../testdata/host.mjs";

test("ignores missing capacity and retains the most recent twelve samples", async () => {
  const panel = await controller(import.meta.url);
  const usage = (used, size) => panel.onEvent({ data: { used, size } });
  for (let i = 0; i < 13; i++) usage(i, 100);
  usage(42, 0);
  const [label, chart] = panel.render().children;
  assert.equal(label.text, "Context 12%");
  assert.equal(chart.values.length, 12);
  assert.equal(chart.values[0], 1);
});
