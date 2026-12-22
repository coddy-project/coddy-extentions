import { test, expect } from "vitest";
import { activate } from "../test/runtime";
import * as hiveReplay from "./main.js";

test("hive-replay activates with its shipped manifest", async () => {
  await activate("hive-replay");
});

function hiveTask(
  index: number,
  startSec: number,
  durationSec: number,
  opts: { name?: string; running?: boolean; system?: boolean } = {},
) {
  const base = Date.parse("2026-07-29T12:00:00Z");
  const iso = (ms: number) => new Date(ms).toISOString();
  const suffix = String(index).padStart(4, "0");
  return {
    id: `task-${suffix}`,
    session_id: "sess_parent",
    kind: "agent",
    label: `agent ${opts.name ?? "worker"}: work ${index}`,
    status: opts.running ? "running" : "succeeded",
    running: opts.running ?? false,
    started_at: iso(base + startSec * 1000),
    ...(opts.running
      ? {}
      : { finished_at: iso(base + (startSec + durationSec) * 1000) }),
    agent: {
      name: opts.name ?? "worker",
      session_id: `child-${suffix}`,
      ...(opts.system ? { system: true } : {}),
    },
  };
}

test("hive replay classifies only goal-verifier as a drone", () => {
  expect(
    hiveReplay.isDroneTask({ agent: { name: "goal-verifier" } }),
  ).toBe(true);
  expect(
    hiveReplay.isDroneTask({ agent: { name: "memory", system: true } }),
  ).toBe(false);
  const model = hiveReplay.buildModel(
    [
      hiveTask(1, 0, 10, { name: "goal-verifier" }),
      hiveTask(2, 0, 10, { name: "memory", system: true }),
    ],
    {},
  );
  expect(model.agents.find((a: any) => a.id === "task-0001")?.role).toBe(
    "drone",
  );
  expect(model.agents.find((a: any) => a.id === "task-0002")?.role).toBe(
    "bee",
  );
  const planned = hiveReplay.buildModel(
    [
      {
        id: "task-0003",
        kind: "agent",
        label: "agent worker: later",
        status: "queued",
        running: false,
        agent: { name: "worker", session_id: "child-0003" },
      },
    ],
    {},
  );
  expect(planned.agents[0]?.role).toBe("larva");
  expect(hiveReplay.snapshot(planned, 0).larvaCount).toBe(1);
});

test("hive replay keeps at most twelve live cells and folds finishers into the counter", () => {
  const tasks = [
    ...Array.from({ length: 120 }, (_, i) => hiveTask(i, i, 1)),
    hiveTask(200, 0, 0, { running: true }),
  ];
  const model = hiveReplay.buildModel(tasks, {});
  const layout = hiveReplay.layoutHive(model);
  expect(layout.slotCells).toHaveLength(hiveReplay.HIVE_LIVE_CAPACITY);
  expect(layout.doneCell).toEqual(hiveReplay.HIVE_DONE_CELL);
  const slotKeys = new Set(
    layout.slotCells.map((c: any) => `${c.q},${c.r}`),
  );
  expect(slotKeys.size).toBe(hiveReplay.HIVE_LIVE_CAPACITY);
  for (const cell of layout.agentCell.values()) {
    const key = `${cell.q},${cell.r}`;
    expect(
      slotKeys.has(key) ||
        (cell.q === hiveReplay.HIVE_DONE_CELL.q &&
          cell.r === hiveReplay.HIVE_DONE_CELL.r),
    ).toBe(true);
  }
  expect(layout.width).toBeLessThan(700);
  expect(layout.height).toBeLessThan(700);
  for (let cursor = 0; cursor <= model.beats.length; cursor++) {
    expect(hiveReplay.snapshot(model, cursor).visible.size).toBeLessThanOrEqual(
      hiveReplay.HIVE_LIVE_CAPACITY,
    );
  }
  const final = hiveReplay.snapshot(model, model.beats.length);
  expect(final.foldedCount).toBeGreaterThan(100);
  expect(final.folded.has("task-0200")).toBe(false);
  expect(final.visible.has("task-0200")).toBe(true);
});
