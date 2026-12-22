import { afterEach, expect, test, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { ExtensionRuntime, type ExtensionEntry } from "coddy-runtime";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as first from "../first-extension/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as hello from "../hello/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as localApi from "../local-api/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as streamTools from "../stream-tools/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as workflowTools from "../workflow-tools/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as themeLab from "../theme-lab/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as oceanTheme from "../ocean-theme/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as okCoddy from "../ok-coddy/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as okCoddyAddon from "../ok-coddy-addon/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as neuraldeepOnboarding from "../neuraldeep-onboarding/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as neuraldeepStability from "../neuraldeep-stability/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as hiveReplay from "../hive-replay/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as notesTasks from "../notes-tasks/main.js";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as coddyCat from "../coddy-cat/main.js";
import * as chatComments from "../chat-comments/main.js";

vi.mock("coddy-remote-env", () => ({
  requireEnvironmentReload: vi.fn(),
  onEnvironmentSwitch: vi.fn(),
}));

const modules = {
  "first-extension": first,
  hello,
  "local-api": localApi,
  "stream-tools": streamTools,
  "workflow-tools": workflowTools,
  "theme-lab": themeLab,
  "ocean-theme": oceanTheme,
  "ok-coddy": okCoddy,
  "ok-coddy-addon": okCoddyAddon,
  "neuraldeep-onboarding": neuraldeepOnboarding,
  "neuraldeep-stability": neuraldeepStability,
  "hive-replay": hiveReplay,
  "notes-tasks": notesTasks,
  "coddy-cat": coddyCat,
  "chat-comments": chatComments,
};
const runtimes: ExtensionRuntime[] = [];

function manifest(id: string) {
  return JSON.parse(
    readFileSync(`${id}/manifest.json`, "utf8"),
  ) as Record<string, unknown>;
}

function entry(id: string): ExtensionEntry {
  const source = readFileSync(
    `${id}/main.js`,
    "utf8",
  );
  return {
    ...manifest(id),
    sha256: `package-${id}`,
    entry_sha256: createHash("sha256").update(source).digest("hex"),
    enabled: true,
  } as ExtensionEntry;
}

function transport(id: string, writes?: unknown[]) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/providers/upsert")) {
      writes?.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }
    if (url.includes("/coddy/info"))
      return Response.json({ version: "1.4.23" });
    if (url.includes("/coddy/config")) {
      return Response.json({
        providers: [
          {
            name: "neuraldeep",
            type: "neuraldeep",
            api_base: "https://hub.example/v1",
          },
        ],
      });
    }
    if (url.includes("main.js")) {
      return new Response(
        readFileSync(`${id}/main.js`, "utf8"),
      );
    }
    if (url.includes("style.css")) {
      return new Response(
        readFileSync(`${id}/style.css`, "utf8"),
      );
    }
    return new Response("");
  });
}

async function activate(
  id: string,
  runtime?: ExtensionRuntime,
  writes?: unknown[],
) {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", transport(id, writes));
  URL.createObjectURL = vi.fn(() => `blob:${id}`);
  URL.revokeObjectURL = vi.fn();
  const owner =
    runtime ??
    new ExtensionRuntime(
      vi.fn(),
      async () => modules[id as keyof typeof modules],
    );
  await owner.reconcile([entry(id)]);
  await vi.waitFor(() => {
    if (id === "neuraldeep-onboarding") {
      expect(owner.snapshot().menu.length).toBe(1);
    }
  });
  expect(owner.snapshot().errors[id], id).toBeUndefined();
  runtimes.push(owner);
  return owner;
}

afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("every shipped manifest and example activates unchanged", async () => {
  for (const id of Object.keys(modules)) await activate(id);
});

test("the addon uses targeted operations, not a whole-screen reorder", async () => {
  const runtime = await activate("ok-coddy-addon");
  const rows = runtime.composerHost.descriptors("tabs", [
    { id: "mode", key: "host/mode", placement: "tabs" },
    { id: "model", key: "host/model", placement: "tabs" },
    { id: "future", key: "host/future", placement: "tabs" },
    { id: "reasoning", key: "host/reasoning", placement: "tabs" },
  ]);
  expect(rows.map((row) => row.key)).toEqual([
    "host/mode",
    "host/model",
    "ok-coddy-addon/disco-quick",
    "host/future",
    "host/reasoning",
  ]);
  const settings = runtime.settingsRowAlters.rows[0]!.run(
    [
      { id: "language", label: "Language" },
      { id: "future", label: "Future" },
    ] as never,
    { section: "appearance" },
  );
  expect(settings.map((row) => row.id)).toEqual(["language", "future"]);
  expect(settings[0]!.label).toBe("Interface language");
});

test("the addon invokes the panel owner's trick without touching its DOM", async () => {
  let root: HTMLElement | null = null;
  const runtime = new ExtensionRuntime(
    vi.fn(),
    async (url) => modules[url.replace("blob:", "") as keyof typeof modules],
    vi.fn(),
    (panel) => {
      root = document.createElement("div");
      panel.mount(root, panel.api);
    },
  );
  runtimes.push(runtime);
  vi.stubGlobal("crypto", webcrypto);
  const primary = transport("ok-coddy");
  const addon = transport("ok-coddy-addon");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) =>
      String(input).includes("ok-coddy-addon")
        ? addon(input, init)
        : primary(input, init),
    ),
  );
  const addonSize = readFileSync(
    "ok-coddy-addon/main.js",
    "utf8",
  ).length;
  URL.createObjectURL = vi.fn(
    (blob: Blob) =>
      `blob:${blob.size === addonSize ? "ok-coddy-addon" : "ok-coddy"}`,
  );
  URL.revokeObjectURL = vi.fn();
  await runtime.reconcile([entry("ok-coddy"), entry("ok-coddy-addon")]);
  expect(runtime.snapshot().errors).toEqual({});
  runtime
    .snapshot()
    .menu.find((row) => row.owner === "ok-coddy")!
    .onSelect();
  runtime.hookSlots.invoke("ok-coddy/tricks", { name: "disco" });
  expect(root!.querySelector(".ok-duck")!.getAttribute("data-trick")).toBe(
    "disco",
  );
  root!.remove();
});

test("onboarding writes provider and model once, by name", async () => {
  let root: HTMLElement | null = null;
  const runtime = new ExtensionRuntime(
    vi.fn(),
    async () => neuraldeepOnboarding,
    vi.fn(),
    (panel) => {
      root = document.createElement("div");
      panel.mount(root, panel.api);
    },
  );
  runtimes.push(runtime);
  const writes: unknown[] = [];
  await activate("neuraldeep-onboarding", runtime, writes);
  runtime.snapshot().menu[0]!.onSelect();
  const input = root!.querySelector("input")! as HTMLInputElement;
  input.value = "sk-test";
  const create = [...root!.querySelectorAll("button")].find(
    (button) => button.textContent === "Create provider",
  )!;
  create.click();
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    provider: { name: "neuraldeep", type: "neuraldeep", api_key: "sk-test" },
    models: [{ model: "neuraldeep/qwen3.6-35b-a3b" }],
  });
  expect(JSON.stringify(writes[0])).not.toMatch(/providers\.\d/);
  root!.remove();
});

test("the stream example transforms semantic deltas without parsing raw SSE", async () => {
  const runtime = await activate("stream-tools");
  const transformed = runtime.incoming.process({
    sessionId: "s1",
    transport: "post",
    event: "response.output_text.delta",
    id: "1",
    data: '{"delta":"hello"}',
  });
  expect(JSON.parse(transformed)).toEqual({ delta: "HELLO" });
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

test("coddy cat walks only during working activities and stays inside the status text", () => {
  for (const activity of [
    "thinking",
    "writing",
    "tool",
    "waiting",
    "preparing",
  ]) {
    expect(coddyCat.shouldWalk({ turnActive: true, activity })).toBe(true);
  }
  expect(coddyCat.shouldWalk({ turnActive: false, activity: "thinking" })).toBe(
    false,
  );
  expect(coddyCat.shouldWalk({ turnActive: true, activity: "idle" })).toBe(
    false,
  );
  expect(
    coddyCat.shouldWalk({
      turnActive: true,
      activity: "tool",
      permissionPending: true,
    }),
  ).toBe(false);
  expect(
    coddyCat.shouldWalk({
      turnActive: true,
      activity: "thinking",
      questionPending: true,
    }),
  ).toBe(false);

  const placed = coddyCat.placeCat({
    statusRect: { top: 500, bottom: 521 },
    trackRect: { left: 100, right: 900 },
    viewportRect: { top: 100, bottom: 800 },
    viewportWidth: 1280,
    viewportHeight: 800,
    catWidth: 24,
    catHeight: 12,
  });
  expect(placed).toEqual({ top: 487, minX: 100, maxX: 876 });
  expect(placed.maxX + 24).toBeLessThanOrEqual(900);
  expect(
    coddyCat.placeCat({
      statusRect: { top: 500, bottom: 521 },
      trackRect: { left: 100, right: 120 },
      viewportRect: { top: 100, bottom: 800 },
      viewportWidth: 1280,
      viewportHeight: 800,
      catWidth: 24,
      catHeight: 12,
    }),
  ).toBeNull();

  expect(coddyCat.chooseRestAction("thinking", 0)).toBe("sit");
  expect(coddyCat.chooseRestAction("thinking", 0, "sit")).toBe("groom");
  expect(coddyCat.restDurationMs("sit", 0)).toBe(900);
  expect(coddyCat.restDurationMs("doze", 1)).toBe(2800);
});

test("coddy cat hides outside the session route but tolerates hosts without route info", () => {
  expect(
    coddyCat.isChatRoute({ branch: "session", sessionId: "s1" }),
  ).toBe(true);
  for (const branch of [
    "settings",
    "history",
    "scheduler",
    "statistics",
    "docs",
    "swarm",
    "draft",
    "none",
  ]) {
    expect(coddyCat.isChatRoute({ branch, sessionId: null })).toBe(false);
  }
  expect(coddyCat.isChatRoute(null)).toBe(true);
  expect(coddyCat.isChatRoute({})).toBe(true);
});

test("coddy cat pose frames are compact 24x12 sprites with closed-eye sleep and blink", () => {
  for (const [pose, count] of Object.entries(
    coddyCat.CAT_POSE_FRAME_COUNTS as Record<string, number>,
  )) {
    for (let frame = 0; frame < count; frame++) {
      const rows = coddyCat.composeCat(pose, frame, false);
      expect(rows).toHaveLength(12);
      for (const row of rows) expect(row).toHaveLength(24);
    }
  }
  expect(coddyCat.composeCat("walk", 0, true)).not.toEqual(
    coddyCat.composeCat("walk", 0, false),
  );
  expect(coddyCat.composeCat("doze", 0, true)).toEqual(
    coddyCat.composeCat("doze", 0, false),
  );
  expect(coddyCat.composeCat("look", 0, false)).toEqual(
    coddyCat.composeCat("walk", 0, false),
  );
  expect(coddyCat.poseFrameIndex("groom", 155)).toBe(1);
  expect(coddyCat.poseFrameIndex("stretch", 300)).toBe(1);
  expect(coddyCat.poseFrameIndex("sit", 9999)).toBe(0);
});

test("coddy cat routine walks, rests, avoids repeats and notices activity changes", () => {
  const zero = () => 0;
  let routine = coddyCat.createRoutine(0, zero);
  expect(routine.action).toBe("walk");
  expect(routine.nextRestAt).toBe(1300);
  routine = coddyCat.advanceRoutine(routine, 500, "thinking", {}, zero);
  expect(routine.action).toBe("walk");
  expect(routine.lastActivity).toBe("thinking");

  routine = coddyCat.advanceRoutine(routine, 1300, "thinking", {}, zero);
  expect(routine.action).toBe("sit");
  expect(routine.until).toBe(2200);
  expect(routine.nextRestAt).toBe(3900);
  routine = coddyCat.advanceRoutine(routine, 2200, "thinking", {}, zero);
  expect(routine.action).toBe("walk");
  routine = coddyCat.advanceRoutine(routine, 3900, "thinking", {}, zero);
  expect(routine.action).toBe("groom");

  let noticed = coddyCat.createRoutine(0, zero);
  noticed = coddyCat.advanceRoutine(noticed, 0, "thinking", {}, zero);
  noticed = coddyCat.advanceRoutine(noticed, 800, "tool", {}, zero);
  expect(noticed.action).toBe("look");
  expect(noticed.until).toBe(1180);
  noticed = coddyCat.advanceRoutine(noticed, 900, "tool", {}, zero);
  expect(noticed.action).toBe("look");
  noticed = coddyCat.advanceRoutine(noticed, 1180, "tool", {}, zero);
  expect(noticed.action).toBe("walk");
  noticed = coddyCat.advanceRoutine(noticed, 1200, "writing", {}, zero);
  expect(noticed.action).toBe("walk");

  let guarded = coddyCat.createRoutine(0, zero);
  guarded = coddyCat.advanceRoutine(
    guarded,
    1300,
    "thinking",
    { canRest: false, canNotice: false },
    zero,
  );
  expect(guarded.action).toBe("walk");
  expect(guarded.nextRestAt).toBe(1300);
});
