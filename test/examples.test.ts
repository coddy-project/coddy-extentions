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

// @ts-expect-error - JavaScript example, no generated declaration module
import * as sauronEye from "../sauron-eye/main.js";

vi.mock("coddy-remote-env", () => ({
  requireEnvironmentReload: vi.fn(),
  onEnvironmentSwitch: vi.fn(),
}));

const modules = {
  "sauron-eye": sauronEye,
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

test("sauron eye folds wrapped text rects into one rect per rendered line", () => {
  const lines = sauronEye.linesFromRects([
    { left: 40, right: 300, top: 100, bottom: 120 },
    { left: 40, right: 420, top: 100.5, bottom: 120.5 },
    { left: 40, right: 260, top: 124, bottom: 144 },
    { left: 40, right: 40, top: 124, bottom: 144 },
    { left: 40, right: 180, top: 20, bottom: 40 },
  ]);
  expect(lines).toHaveLength(3);
  expect(lines.map((line: any) => line.top)).toEqual([20, 100, 124]);
  expect(lines[1]).toMatchObject({ left: 40, right: 420 });
  expect(lines[2]).toMatchObject({ left: 40, right: 260 });
  expect(sauronEye.linesFromRects([])).toEqual([]);
});

test("sauron eye watches the line nearest its anchor", () => {
  const lines = [
    { left: 0, right: 200, top: 100, bottom: 120, center: 110 },
    { left: 0, right: 260, top: 130, bottom: 150, center: 140 },
    { left: 0, right: 180, top: 160, bottom: 180, center: 170 },
  ];
  expect(sauronEye.watchedLineIndex(lines, 138)).toBe(1);
  expect(sauronEye.watchedLineIndex(lines, 0)).toBe(0);
  expect(sauronEye.watchedLineIndex(lines, 400)).toBe(2);
  expect(sauronEye.watchedLineIndex([], 100)).toBe(-1);
});

test("sauron eye watches the writing tip while the chat writes", () => {
  const viewport = { top: 60, bottom: 760, height: 700 };
  expect(sauronEye.anchorYFor(viewport, false)).toBeCloseTo(60 + 700 * 0.42);
  expect(sauronEye.anchorYFor(viewport, true)).toBe(760 - 26);
  expect(
    sauronEye.lineTarget({ left: 40, right: 320, top: 100, bottom: 120 }),
  ).toEqual({ x: 320, y: 110 });
  expect(sauronEye.lineTarget(null)).toBeNull();
});

test("sauron eye clamps the pupil to its socket and saturates with distance", () => {
  const far = sauronEye.gazeOffset({ x: 0, y: 0 }, { x: -1000, y: 0 });
  expect(far.x).toBeCloseTo(-4);
  expect(far.y).toBeCloseTo(0);
  const near = sauronEye.gazeOffset({ x: 0, y: 0 }, { x: -40, y: 0 });
  expect(Math.abs(near.x)).toBeGreaterThan(0);
  expect(Math.abs(near.x)).toBeLessThan(Math.abs(far.x));
  const down = sauronEye.gazeOffset({ x: 0, y: 0 }, { x: 0, y: 400 });
  expect(down.y).toBeGreaterThan(1.8);
  expect(down.y).toBeLessThanOrEqual(2.4);
  expect(sauronEye.gazeOffset({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual({
    x: 0,
    y: 0,
    distance: 0,
  });
});

test("sauron eye smooths its gaze frame-rate independently", () => {
  expect(sauronEye.approach(0, 10, 0)).toBe(0);
  expect(sauronEye.approach(0, 10, 110, 110)).toBeCloseTo(5);
  // A stall of any length counts as the 250ms the smoothing step allows.
  expect(sauronEye.approach(0, 10, 990, 110)).toBeCloseTo(
    sauronEye.approach(0, 10, 250, 110),
  );
  expect(sauronEye.approach(4, Number.NaN, 16)).toBe(4);
  const slow = sauronEye.approach(0, 10, 16, 300);
  const fast = sauronEye.approach(0, 10, 16, 60);
  expect(fast).toBeGreaterThan(slow);
});

test("sauron eye rides the right margin when it fits and stays inside otherwise", () => {
  const wide = sauronEye.eyePlacement({
    size: 104,
    gap: 16,
    viewWidth: 1280,
    viewHeight: 900,
    columnRight: 900,
    columnTop: 60,
    columnBottom: 820,
    lineCenter: 400,
  });
  expect(wide).toEqual({ x: 916, y: 348, inMargin: true });
  const narrow = sauronEye.eyePlacement({
    size: 68,
    gap: 16,
    viewWidth: 390,
    viewHeight: 844,
    columnRight: 390,
    columnTop: 60,
    columnBottom: 700,
    lineCenter: 400,
  });
  expect(narrow.inMargin).toBe(false);
  expect(narrow.x).toBe(306);
  expect(narrow.y).toBe(68);
  const clamped = sauronEye.eyePlacement({
    size: 104,
    gap: 16,
    viewWidth: 1280,
    viewHeight: 900,
    columnRight: 900,
    columnTop: 60,
    columnBottom: 150,
    lineCenter: 900,
  });
  // A column shorter than the eye keeps it at the column's top edge.
  expect(clamped.y).toBe(68);
});

test("sauron eye blinks shut and drifts while idle", () => {
  expect(sauronEye.blinkAmount(0)).toBe(0);
  expect(sauronEye.blinkAmount(190 * 0.4)).toBeCloseTo(1);
  expect(sauronEye.blinkAmount(190)).toBe(0);
  expect(sauronEye.blinkAmount(4000)).toBe(0);
  for (const at of [0, 800, 1400, 2400]) {
    const drift = sauronEye.driftOffset(at);
    expect(Math.abs(drift.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(drift.y)).toBeLessThanOrEqual(0.8);
  }
});

test("sauron eye turns session states into its manners", () => {
  expect(
    sauronEye.eyeStateFor({ turnActive: false, activity: "idle", draft: "" }),
  ).toBe("idle");
  expect(
    sauronEye.eyeStateFor({
      turnActive: false,
      activity: "idle",
      draft: "  a held draft  ",
    }),
  ).toBe("summoned");
  expect(
    sauronEye.eyeStateFor({
      turnActive: true,
      activity: "writing",
      atBottom: true,
    }),
  ).toBe("writing");
  expect(
    sauronEye.eyeStateFor({
      turnActive: true,
      activity: "thinking",
      atBottom: true,
    }),
  ).toBe("working");
  // The Ring is out of sight: a running turn read from far up the transcript.
  expect(
    sauronEye.eyeStateFor({
      turnActive: true,
      activity: "writing",
      atBottom: false,
    }),
  ).toBe("searching");
  // A pending decision outweighs every other state.
  for (const input of [
    { turnActive: true, activity: "permission", atBottom: false },
    { turnActive: false, permissionPending: true, draft: "draft" },
    { turnActive: true, activity: "writing", questionPending: true },
  ]) {
    expect(sauronEye.eyeStateFor(input)).toBe("demand");
  }
});

test("sauron eye is lidless while anything is pending and widens for a demand", () => {
  expect(sauronEye.blinkAllowed("idle")).toBe(true);
  for (const state of [
    "summoned",
    "working",
    "writing",
    "searching",
    "demand",
  ]) {
    expect(sauronEye.blinkAllowed(state)).toBe(false);
  }
  expect(sauronEye.pupilRadiusFor("demand")).toBeGreaterThan(
    sauronEye.pupilRadiusFor("writing"),
  );
  expect(sauronEye.pupilRadiusFor("writing")).toBeGreaterThan(
    sauronEye.pupilRadiusFor("idle"),
  );
  expect(sauronEye.pupilRadiusFor("nonsense")).toBe(
    sauronEye.pupilRadiusFor("idle"),
  );
});

test("sauron eye sees its writing tip only at the bottom of the transcript", () => {
  expect(
    sauronEye.isAtBottom({ scrollHeight: 2400, clientHeight: 700, scrollTop: 1700 }),
  ).toBe(true);
  expect(
    sauronEye.isAtBottom({ scrollHeight: 2400, clientHeight: 700, scrollTop: 1680 }),
  ).toBe(true);
  expect(
    sauronEye.isAtBottom({ scrollHeight: 2400, clientHeight: 700, scrollTop: 1600 }),
  ).toBe(false);
  expect(sauronEye.isAtBottom({})).toBe(true);
});

test("sauron eye reads along a resting line and sweeps when searching", () => {
  expect(sauronEye.scanFraction(0)).toBeCloseTo(0.5);
  expect(sauronEye.scanFraction(1500 * Math.PI * 0.5)).toBeCloseTo(1);
  expect(sauronEye.scanFraction(-1500 * Math.PI * 0.5)).toBeCloseTo(0);
  for (const at of [0, 90, 200, 340, 520]) {
    const fraction = sauronEye.scanFraction(at);
    expect(fraction).toBeGreaterThanOrEqual(0);
    expect(fraction).toBeLessThanOrEqual(1);
    expect(Math.abs(sauronEye.searchOffset(at))).toBeLessThanOrEqual(3.2);
  }
  expect(sauronEye.searchOffset(0)).toBe(0);
  expect(sauronEye.searchOffset(220 * Math.PI * 0.5)).toBeCloseTo(3.2);
  expect(sauronEye.searchOffset(220 * Math.PI * 1.5)).toBeCloseTo(-3.2);
});

function pixelCounts(grid) {
  const counts = {};
  for (const cell of grid) counts[cell] = (counts[cell] ?? 0) + 1;
  return counts;
}

test("sauron eye draws a pixel sprite with a dark slit pupil in the socket", () => {
  const colors = sauronEye.EYE_COLORS;
  expect(sauronEye.EYE_COLS).toBe(28);
  expect(sauronEye.EYE_ROWS).toBe(28);
  expect(sauronEye.EYE_PALETTE).toHaveLength(17);
  for (const [name, index] of Object.entries(colors)) {
    if (name === "empty") continue;
    expect(typeof sauronEye.EYE_PALETTE[index]).toBe("string");
    expect(sauronEye.EYE_PALETTE[index].length).toBeGreaterThan(3);
  }

  const grid = sauronEye.pixelEye({ state: "idle", timeMs: 0 });
  expect(grid).toHaveLength(28 * 28);
  for (const cell of grid) expect(cell).toBeLessThan(sauronEye.EYE_PALETTE.length);
  const counts = pixelCounts(grid);
  expect(counts[colors.pupil]).toBeGreaterThan(10);
  expect(counts[colors.core] ?? 0).toBeGreaterThan(10);
  expect(counts[colors.outer] ?? 0).toBeGreaterThan(10);
  // The pupil is a slit at the socket's centre columns.
  const centre = sauronEye.pixelEye({ state: "idle", timeMs: 0, blink: 0 });
  expect(Array.from(centre).length).toBe(784);
  expect(centre[16 * 28 + 13]).toBe(colors.pupil);
  expect(centre[16 * 28 + 14]).toBe(colors.pupil);
  // Deterministic: the same input is the same frame.
  expect(Array.from(sauronEye.pixelEye({ state: "idle", timeMs: 1234 }))).toEqual(
    Array.from(sauronEye.pixelEye({ state: "idle", timeMs: 1234 })),
  );
});

test("sauron eye widens the pupil for a demand and shuts it for a blink", () => {
  const colors = sauronEye.EYE_COLORS;
  const idle = pixelCounts(
    sauronEye.pixelEye({ state: "idle", pupilRx: sauronEye.pupilRadiusFor("idle") }),
  );
  const demand = pixelCounts(
    sauronEye.pixelEye({ state: "demand", pupilRx: sauronEye.pupilRadiusFor("demand") }),
  );
  expect(demand[colors.pupil]).toBeGreaterThan(idle[colors.pupil] * 2);
  const shut = pixelCounts(sauronEye.pixelEye({ state: "idle", blink: 1 }));
  expect(shut[colors.pupil] ?? 0).toBe(0);
  // The socket is shut: nothing of the iris shows inside it (flames above the
  // lids keep burning, so only the socket rows are checked).
  const shutInside = Array.from(sauronEye.pixelEye({ state: "idle", blink: 1 }))
    .slice(10 * 28, 22 * 28)
    .filter(
      (cell) =>
        cell === colors.core ||
        cell === colors.mid ||
        cell === colors.outer ||
        cell === colors.glow,
    );
  expect(shutInside).toHaveLength(0);
  const open = pixelCounts(sauronEye.pixelEye({ state: "idle", blink: 0 }));
  expect(open[colors.lid] + open[colors.lidHot]).toBeGreaterThan(20);
});

test("sauron eye moves the pixel iris with the gaze and fires the flames", () => {
  const colors = sauronEye.EYE_COLORS;
  const centreOf = (grid, wanted) => {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] !== wanted) continue;
      sum += i % 28;
      count++;
    }
    return count ? sum / count : 0;
  };
  const left = sauronEye.pixelEye({ state: "idle", gazeX: -4, gazeY: 0 });
  const right = sauronEye.pixelEye({ state: "idle", gazeX: 4, gazeY: 0 });
  expect(centreOf(right, colors.pupil)).toBeGreaterThan(centreOf(left, colors.pupil) + 4);
  // Gaze is clamped to the socket.
  expect(
    Array.from(sauronEye.pixelEye({ state: "idle", gazeX: 99 })).join(","),
  ).toBe(Array.from(sauronEye.pixelEye({ state: "idle", gazeX: 4 })).join(","));

  const flame = (timeMs) => {
    const grid = sauronEye.pixelEye({ state: "writing", timeMs });
    let lit = 0;
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 28; x++) {
        const cell = grid[y * 28 + x];
        if (
          cell === colors.glow ||
          cell === colors.core ||
          cell === colors.mid ||
          cell === colors.outer
        ) {
          lit++;
        }
      }
    }
    return lit;
  };
  expect(flame(0)).toBeGreaterThan(0);
  const frames = [0, 75, 150, 225].map(flame);
  expect(new Set(frames).size).toBeGreaterThan(1);
  const idleFlame = sauronEye.pixelEye({ state: "idle", timeMs: 0 });
  const writingFlame = sauronEye.pixelEye({ state: "writing", timeMs: 0 });
  expect(flame(0)).toBeGreaterThan(0);
  expect(Array.from(writingFlame).join(",")).not.toBe(
    Array.from(idleFlame).join(","),
  );
});

test("sauron eye knows the rows the agent is busy in", () => {
  expect(sauronEye.isActivityRowId("th_1_0")).toBe(true);
  expect(sauronEye.isActivityRowId("th_2_m9")).toBe(true);
  expect(sauronEye.isActivityRowId("tc_call_1")).toBe(true);
  expect(sauronEye.isActivityRowId("cmp_m1")).toBe(true);
  expect(sauronEye.isActivityRowId("goal_1")).toBe(true);
  for (const id of [
    "u_1",
    "as_1",
    "as_2_1",
    "pp_x",
    "qp_x",
    "wake_1",
    "pd_m3",
    "generation_2026-12-20T15:31:41.98Z",
    "",
  ]) {
    expect(sauronEye.isActivityRowId(id)).toBe(false);
  }
  expect(sauronEye.isActivityRowId(null)).toBe(false);

  // A tool row tells whether it is still running.
  for (const live of ["pending", "in_progress", "running", " In_Progress "]) {
    expect(sauronEye.isLiveToolStatus(live)).toBe(true);
  }
  for (const done of ["", "completed", "failed", "cancelled", null]) {
    expect(sauronEye.isLiveToolStatus(done)).toBe(false);
  }
});

test("sauron eye casts its rays at the newest visible busy rows", () => {
  const row = (top: number) => ({
    top,
    bottom: top + 20,
    left: 100,
    right: 700,
    width: 600,
    height: 20,
  });
  const rows = [
    { id: "th_1_0", rect: row(100) },
    { id: "tc_a", rect: row(400) },
    { id: "u_1", rect: row(300) },
    { id: "as_1", rect: row(500) },
    { id: "tc_b", rect: row(150) },
    { id: "th_9_9", rect: row(2000) },
  ];
  const viewport = { top: 0, bottom: 900, height: 900 };
  expect(
    sauronEye.activityRayRows(rows, viewport, 2).map((r: any) => r.id),
  ).toEqual(["tc_a", "tc_b"]);
  expect(
    sauronEye.activityRayRows(rows, viewport, 5).map((r: any) => r.id),
  ).toEqual(["tc_a", "tc_b", "th_1_0"]);
  expect(sauronEye.activityRayRows([], viewport)).toEqual([]);
  // Rows outside `[data-row-id]` (the todo list, the live generation line)
  // arrive flagged as activity.
  const flagged = [
    { id: "as_1", rect: row(200) },
    { id: "", activity: true, rect: row(300) },
  ];
  expect(sauronEye.activityRayRows(flagged, viewport, 1).map((r: any) => r.rect.top))
    .toEqual([300]);
  // The ray lands near the row's text start at mid-height.
  expect(
    sauronEye.rowRayPoint({ left: 100, top: 200, width: 600, height: 20 }),
  ).toEqual({ x: 122, y: 210 });
  expect(
    sauronEye.rowRayPoint({ left: 100, top: 200, width: 40, height: 20 }),
  ).toEqual({ x: 112, y: 210 });
  expect(sauronEye.rowRayPoint(null)).toBeNull();
});

test("sauron eye rays are marching pixel staircases", () => {
  const flat = sauronEye.rayCells(
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { cell: 4, dash: 3, gap: 3, phase: 0 },
  );
  expect(flat.steps).toBe(11);
  expect(flat.cells.map((c: any) => c.x)).toEqual([0, 4, 8, 24, 28, 32]);
  expect(flat.cells.every((c: any) => c.y === 0)).toBe(true);
  const shifted = sauronEye.rayCells(
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { cell: 4, dash: 3, gap: 3, phase: 1 },
  );
  // The dashes march away from `from` (where the Eye sits): one phase step
  // moves every lit run one cell further along the ray.
  expect(shifted.cells.map((c: any) => c.x)).toEqual([4, 8, 12, 28, 32, 36]);
  const wrapped = sauronEye.rayCells(
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { cell: 4, dash: 3, gap: 3, phase: -1 },
  );
  expect(wrapped.cells.map((c: any) => c.x)).toEqual([0, 4, 20, 24, 28]);
  const cut = sauronEye.rayCells(
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { cell: 4, dash: 3, gap: 3, phase: 0, limit: 3 },
  );
  expect(cut.steps).toBe(3);
  expect(cut.cells.map((c: any) => c.x)).toEqual([0, 4, 8]);
  const vertical = sauronEye.rayCells(
    { x: 0, y: 0 },
    { x: 0, y: 40 },
    { cell: 4, dash: 3, gap: 3, phase: 0 },
  );
  expect(vertical.cells.map((c: any) => c.y)).toEqual([0, 4, 8, 24, 28, 32]);
  expect(vertical.cells.every((c: any) => c.x === 0)).toBe(true);
  const same = sauronEye.rayCells(
    { x: 3, y: 3 },
    { x: 3, y: 3 },
    { cell: 4, dash: 3, gap: 3, phase: 0 },
  );
  expect(same.steps).toBe(1);
  expect(same.cells).toEqual([{ x: 0, y: 0, t: 0 }]);
  expect(sauronEye.rayCells({ x: Number.NaN, y: 0 }, { x: 1, y: 1 })).toEqual({
    cells: [],
    steps: 0,
  });
});

test("sauron eye spotlight sweeps a busy row from end to end and back", () => {
  expect(sauronEye.spotlightSweep(0)).toBe(0);
  expect(sauronEye.spotlightSweep(1750)).toBeCloseTo(0.5);
  expect(sauronEye.spotlightSweep(3500)).toBeCloseTo(1);
  expect(sauronEye.spotlightSweep(5250)).toBeCloseTo(0.5);
  expect(sauronEye.spotlightSweep(7000)).toBeCloseTo(0);
  expect(sauronEye.spotlightSweep(-1750)).toBeCloseTo(0.5);
  for (const at of [0, 500, 1200, 2400, 3600, 5400, 6900]) {
    const value = sauronEye.spotlightSweep(at);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
  const row = { left: 100, right: 700, top: 200, height: 24, width: 600 };
  expect(sauronEye.spotlightPoint(row, 0)).toEqual({ x: 112, y: 212 });
  expect(sauronEye.spotlightPoint(row, 0.5)).toEqual({ x: 400, y: 212 });
  expect(sauronEye.spotlightPoint(row, 1)).toEqual({ x: 688, y: 212 });
  // A fraction past either end stays on the row.
  expect(sauronEye.spotlightPoint(row, 5)).toEqual({ x: 688, y: 212 });
  expect(sauronEye.spotlightPoint(row, -3)).toEqual({ x: 112, y: 212 });
  // A row narrower than the insets keeps the spot inside its own text.
  expect(sauronEye.spotlightPoint({ left: 100, top: 0, width: 20, height: 20 }, 1))
    .toEqual({ x: 110, y: 10 });
  expect(sauronEye.spotlightPoint(null, 0.5)).toBeNull();
});

test("sauron eye reads only the visible band between header and composer", () => {
  const band = sauronEye.visibleBand(
    { top: 0, bottom: 900, height: 900 },
    { headerBottom: 72, composerTop: 721 },
  );
  expect(band).toEqual({ top: 72, bottom: 721, height: 649 });
  // Overlays that do not overlap the scroller leave it whole.
  expect(
    sauronEye.visibleBand(
      { top: 72, bottom: 844, height: 772 },
      { headerBottom: 72, composerTop: 900 },
    ),
  ).toEqual({ top: 72, bottom: 844, height: 772 });
  expect(sauronEye.visibleBand({ top: 0, height: 800 })).toEqual({
    top: 0,
    bottom: 800,
    height: 800,
  });
  expect(sauronEye.visibleBand(null, { headerBottom: 100 })).toEqual({
    top: 0,
    bottom: 0,
    height: 0,
  });

  const row = (top: number, bottom: number) => ({
    left: 100,
    right: 900,
    top,
    bottom,
    width: 800,
    height: bottom - top,
  });
  // A row entirely behind the composer is out of sight: nothing is clipped in.
  expect(sauronEye.clipRectToBand(row(800, 820), 72, 721)).toBeNull();
  expect(sauronEye.clipRectToBand(row(20, 40), 72, 721)).toBeNull();
  expect(sauronEye.clipRectToBand(row(300, 340), 72, 721)).toEqual({
    left: 100,
    right: 900,
    top: 300,
    bottom: 340,
    width: 800,
    height: 40,
    center: 320,
  });
  // A row half hidden behind the composer keeps only its visible part.
  expect(sauronEye.clipRectToBand(row(700, 760), 72, 721)).toMatchObject({
    top: 700,
    bottom: 721,
    height: 21,
    center: 710.5,
  });
  expect(sauronEye.clipRectToBand(null, 72, 721)).toBeNull();

  // The spotlight never targets a row behind the composer, so a scrolled
  // transcript does not pull the ray under the input.
  const hidden = { id: "tc_a", rect: row(800, 820) };
  const shown = { id: "tc_b", rect: row(300, 340) };
  const view = { top: band.top, bottom: band.bottom };
  expect(sauronEye.activityRayRows([hidden, shown], view, 1).map((r: any) => r.id))
    .toEqual(["tc_b"]);
  expect(sauronEye.activityRayRows([hidden], view, 1)).toEqual([]);
});

test("sauron eye ignores thoughts from an earlier turn", () => {
  expect(sauronEye.isTurnStartRowId("u_5")).toBe(true);
  expect(sauronEye.isTurnStartRowId("wake_2")).toBe(true);
  for (const id of ["as_5", "th_5_0", "tc_a", "goal_1", "generation_1", "", null]) {
    expect(sauronEye.isTurnStartRowId(id)).toBe(false);
  }
  // The last user prompt is the boundary: rows above it are an earlier turn,
  // the rows after it belong to the turn that prompt opened.
  expect(sauronEye.turnActivityFlags(["u_1", "as_1", "th_1_0"])).toEqual([
    false,
    true,
    true,
  ]);
  expect(
    sauronEye.turnActivityFlags(["th_1_0", "tc_a", "u_2", "as_2"]),
  ).toEqual([false, false, false, true]);
  expect(
    sauronEye.turnActivityFlags(["u_1", "th_1_0", "u_2", "as_2", "th_2_1", "tc_x"]),
  ).toEqual([false, false, false, true, true, true]);
  // No turn start in view: nothing is the current turn's thought.
  expect(sauronEye.turnActivityFlags(["th_1_0", "tc_a"])).toEqual([false, false]);
  expect(sauronEye.turnActivityFlags([])).toEqual([]);

  const view = { top: 0, bottom: 900 };
  const row = (top: number) => ({
    left: 100,
    right: 700,
    top,
    bottom: top + 20,
    width: 600,
    height: 20,
  });
  // A DOM row flagged activity:false is not a target even with a thought id.
  const rows = [
    { id: "th_1_0", activity: false, rect: row(100) },
    { id: "tc_x", activity: true, rect: row(400) },
  ];
  expect(sauronEye.activityRayRows(rows, view, 1).map((r: any) => r.id)).toEqual([
    "tc_x",
  ]);
  expect(sauronEye.activityRayRows(rows.slice(0, 1), view, 1)).toEqual([]);
});

test("sauron eye clamps a line to the text column so the ray never flies out", () => {
  // A long command clipped by CSS ellipsis still reports its full text rect
  // far past the column and even past the Eye at the right margin.
  const longLine = { left: 240, right: 2600, top: 300, bottom: 320, center: 310 };
  const fit = sauronEye.clampLineToColumn(longLine, 224, 1140, 74, 719);
  expect(fit).toEqual({
    left: 240,
    right: 1140,
    top: 300,
    bottom: 320,
    width: 900,
    height: 20,
    center: 310,
  });
  // The whole sweep stays in the column, left of the Eye in the margin.
  for (const fraction of [0, 0.5, 1]) {
    const point = sauronEye.spotlightPoint(fit, fraction);
    expect(point.x).toBeGreaterThanOrEqual(240);
    expect(point.x).toBeLessThanOrEqual(1140);
    expect(point.x).toBeLessThan(1152);
  }
  // A line partly behind the composer keeps only its visible strip.
  const tall = { left: 300, right: 500, top: 700, bottom: 780, center: 740 };
  const fitTall = sauronEye.clampLineToColumn(tall, 224, 1140, 74, 719);
  expect(fitTall.top).toBe(700);
  expect(fitTall.bottom).toBe(719);
  expect(fitTall.height).toBe(19);
  // Nothing inside the column or the band: no target at all.
  expect(
    sauronEye.clampLineToColumn({ left: 1200, right: 2600, top: 300, bottom: 320 }, 224, 1140, 74, 719),
  ).toBeNull();
  expect(
    sauronEye.clampLineToColumn({ left: 240, right: 900, top: 760, bottom: 780 }, 224, 1140, 74, 719),
  ).toBeNull();
  expect(sauronEye.clampLineToColumn(null, 224, 1140, 74, 719)).toBeNull();
});

test("sauron eye is calm outside the text and excited on it", () => {
  const band = { top: 72, bottom: 721 };
  const column = { left: 222, right: 1142 };
  expect(
    sauronEye.pointerOverText({ x: 600, y: 400 }, band, column),
  ).toBe(true);
  // Over the composer, the header, the margin or absent.
  expect(
    sauronEye.pointerOverText({ x: 600, y: 800 }, band, column),
  ).toBe(false);
  expect(
    sauronEye.pointerOverText({ x: 600, y: 40 }, band, column),
  ).toBe(false);
  expect(
    sauronEye.pointerOverText({ x: 120, y: 400 }, band, column),
  ).toBe(false);
  expect(sauronEye.pointerOverText(null, band, column)).toBe(false);

  // Excited: wider slit, faster and taller flames, fast halo pulse.
  expect(sauronEye.pupilRadiusFor("idle", true)).toBeGreaterThan(
    sauronEye.pupilRadiusFor("idle"),
  );
  expect(sauronEye.pupilRadiusFor("demand", true)).toBeGreaterThan(
    sauronEye.pupilRadiusFor("demand"),
  );
  const flameCells = (grid: Uint8Array) => {
    const colors = sauronEye.EYE_COLORS;
    let count = 0;
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 28; x++) {
        const cell = grid[y * 28 + x];
        if (
          cell === colors.glow ||
          cell === colors.core ||
          cell === colors.mid ||
          cell === colors.outer
        ) {
          count++;
        }
      }
    }
    return count;
  };
  const calm = sauronEye.pixelEye({ state: "idle", timeMs: 0, focus: false });
  const excited = sauronEye.pixelEye({ state: "idle", timeMs: 0, focus: true });
  expect(flameCells(excited)).toBeGreaterThan(flameCells(calm));
  // The excited flames change step sooner than the calm ones.
  expect(
    Array.from(sauronEye.pixelEye({ state: "idle", timeMs: 120, focus: true })).join(","),
  ).not.toBe(Array.from(excited).join(","));
  expect(
    Array.from(sauronEye.pixelEye({ state: "idle", timeMs: 120, focus: false })).join(","),
  ).toBe(Array.from(calm).join(","));
  // The halo breathes faster when excited.
  const haloCount = (grid: Uint8Array) => {
    const colors = sauronEye.EYE_COLORS;
    let count = 0;
    for (const cell of grid) {
      if (
        cell === colors.haloDim ||
        cell === colors.haloMid ||
        cell === colors.haloHot ||
        cell === colors.haloDemand
      ) {
        count++;
      }
    }
    return count;
  };
  const calmA = sauronEye.pixelEye({ state: "idle", timeMs: 0, focus: false });
  const calmB = sauronEye.pixelEye({ state: "idle", timeMs: 620, focus: false });
  const fastA = sauronEye.pixelEye({ state: "idle", timeMs: 0, focus: true });
  const fastB = sauronEye.pixelEye({ state: "idle", timeMs: 150, focus: true });
  expect(haloCount(calmA)).toBeGreaterThan(0);
  expect(haloCount(calmB)).toBe(haloCount(calmA));
  expect(haloCount(fastA)).toBe(haloCount(calmA));
  const haloCell = (grid: Uint8Array) => {
    const colors = sauronEye.EYE_COLORS;
    for (let i = 0; i < grid.length; i++) {
      if (
        grid[i] === colors.haloDim ||
        grid[i] === colors.haloMid ||
        grid[i] === colors.haloHot ||
        grid[i] === colors.haloDemand
      ) {
        return grid[i];
      }
    }
    return 0;
  };
  expect(haloCell(fastA)).not.toBe(haloCell(fastB));
  expect(Array.from(calmA).join(",")).not.toBe(
    Array.from(sauronEye.pixelEye({ state: "idle", timeMs: 620, focus: false })).join(","),
  );
});

test("sauron eye spotlight darts fast along the hovered line", () => {
  // The fast sweep is a 620ms round trip: a side every 310ms.
  expect(sauronEye.dartSweep(0)).toBe(0);
  expect(sauronEye.dartSweep(155)).toBeCloseTo(0.5);
  expect(sauronEye.dartSweep(310)).toBeCloseTo(1);
  expect(sauronEye.dartSweep(465)).toBeCloseTo(0.5);
  expect(sauronEye.dartSweep(620)).toBeCloseTo(0);
  expect(sauronEye.dartSweep(930)).toBeCloseTo(1);
  // Far faster than the 7s sweep of the spotlight on a thought row.
  expect(sauronEye.dartSweep(310, 7000)).toBeLessThan(0.1);
  for (const at of [0, 40, 120, 260, 400, 590, 900]) {
    const value = sauronEye.dartSweep(at);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
  // Each round trip crosses the line twice in about a second.
  let peakCrossings = 0;
  let prev = sauronEye.dartSweep(0);
  for (let at = 20; at <= 2000; at += 20) {
    const cur = sauronEye.dartSweep(at);
    if ((prev < 0.5 && cur >= 0.5) || (prev >= 0.5 && cur < 0.5)) peakCrossings++;
    prev = cur;
  }
  expect(peakCrossings).toBeGreaterThanOrEqual(6);
});

test("sauron eye reads a hovered line twice, then rests while still pulsing", () => {
  // Two fast round trips (1240ms), a side every 310ms.
  expect(sauronEye.dartPhase(0)).toEqual({ settled: false, fraction: 0 });
  expect(sauronEye.dartPhase(155).fraction).toBeCloseTo(0.5);
  expect(sauronEye.dartPhase(310).fraction).toBeCloseTo(1);
  expect(sauronEye.dartPhase(465).fraction).toBeCloseTo(0.5);
  expect(sauronEye.dartPhase(620).fraction).toBeCloseTo(0);
  expect(sauronEye.dartPhase(930).fraction).toBeCloseTo(1);
  expect(sauronEye.dartPhase(1239).settled).toBe(false);
  // After the burst the darting rests at the line's start for good.
  expect(sauronEye.dartPhase(1240)).toEqual({ settled: true, fraction: 0 });
  expect(sauronEye.dartPhase(5000)).toEqual({ settled: true, fraction: 0 });
  expect(sauronEye.dartPhase(-50).settled).toBe(false);

  // The ray is fully there through the burst, then fades out over 260ms
  // and disappears: nothing stays lit on the line afterwards.
  expect(sauronEye.dartFade(0)).toBe(1);
  expect(sauronEye.dartFade(1240)).toBe(1);
  expect(sauronEye.dartFade(1370)).toBeCloseTo(0.5);
  expect(sauronEye.dartFade(1500)).toBe(0);
  expect(sauronEye.dartFade(9000)).toBe(0);
  expect(sauronEye.dartFade(-100)).toBe(1);

  // Settled: the racing flames calm back to the rest height, and the halo
  // keeps pulsing (every 380ms) instead of freezing.
  const colors = sauronEye.EYE_COLORS;
  const flameCells = (grid: Uint8Array) => {
    let count = 0;
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 28; x++) {
        const cell = grid[y * 28 + x];
        if (
          cell === colors.glow ||
          cell === colors.core ||
          cell === colors.mid ||
          cell === colors.outer
        ) {
          count++;
        }
      }
    }
    return count;
  };
  const calm = sauronEye.pixelEye({ state: "idle", timeMs: 0 });
  const burst = sauronEye.pixelEye({ state: "idle", timeMs: 0, focus: true });
  const rested = sauronEye.pixelEye({
    state: "idle",
    timeMs: 0,
    focus: true,
    settled: true,
  });
  expect(flameCells(burst)).toBeGreaterThan(flameCells(calm));
  expect(flameCells(rested)).toBe(flameCells(calm));
  const restA = rested;
  const restMid = sauronEye.pixelEye({
    state: "idle",
    timeMs: 190,
    focus: true,
    settled: true,
  });
  const restB = sauronEye.pixelEye({
    state: "idle",
    timeMs: 380,
    focus: true,
    settled: true,
  });
  // Compare the halo shade (the flames keep their own calm flicker).
  const haloCell = (grid: Uint8Array) => {
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] >= colors.haloDim) return grid[i];
    }
    return 0;
  };
  expect(haloCell(restA)).toBe(haloCell(restMid));
  expect(haloCell(restA)).not.toBe(haloCell(restB));
  // The flames do not race when settled either: a 120ms step equals the calm frame.
  const restLater = sauronEye.pixelEye({
    state: "idle",
    timeMs: 120,
    focus: true,
    settled: true,
  });
  expect(flameCells(restLater)).toBe(flameCells(restA));
});

test("sauron eye focus darts toward the line with the ray", () => {
  const base = { x: -3.8, y: 0.6 };
  const start = sauronEye.dartLook(0, base);
  const end = sauronEye.dartLook(1, base);
  expect(start.x).toBeCloseTo(-4);
  expect(end.x).toBeCloseTo(-2.6);
  expect(start.y).toBeCloseTo(0.2);
  expect(end.y).toBeCloseTo(1);
  // It slides with the ray: further along the line means closer to its end,
  // and it stays on the text's side of the socket, never flipping over.
  expect(start.x).toBeLessThan(end.x);
  expect(end.x).toBeLessThan(0);
  expect(start.y).toBeLessThan(end.y);
  expect(end.x - start.x).toBeGreaterThan(1);
  // Mid-sweep it sits exactly on the gaze toward the lit spot.
  expect(sauronEye.dartLook(0.5, base)).toEqual({ x: -3.8, y: 0.6 });
  // Clamped to the gaze range at both axes.
  expect(sauronEye.dartLook(1, { x: 4, y: 2.4 })).toEqual({ x: 4, y: 2.4 });
  expect(sauronEye.dartLook(0, { x: -4, y: -2.4 })).toEqual({ x: -4, y: -2.4 });
  expect(sauronEye.dartLook(9, base)).toEqual(end);
  expect(sauronEye.dartLook(-3, base)).toEqual(start);
});

test("sauron eye cursor is an arrow whose head is the burning eye", () => {
  const calm = sauronEye.cursorPixels(false);
  const hot = sauronEye.cursorPixels(true);
  expect(sauronEye.CURSOR_COLS).toBe(20);
  expect(sauronEye.CURSOR_ROWS).toBe(22);
  expect(sauronEye.CURSOR_HOTSPOT).toEqual({ x: 1, y: 1 });
  const at = (cells: any[], x: number, y: number) =>
    cells.find((c) => c.x === x && c.y === y);
  // The arrow's tip sits on the hotspot.
  expect(at(calm, 1, 1)).toBeTruthy();
  const colors = new Set(calm.map((c: any) => c.color));
  for (const color of [
    "rgb(42,10,6)", // outline
    "rgb(8,1,1)", // slit pupil
    "rgb(255,251,224)", // spark
    "rgb(255,106,0)", // iris
    "rgb(255,171,36)", // iris mid
    "rgb(255,215,102)", // iris core
    "rgb(179,39,0)", // deep rim and tail darks
  ]) {
    expect(colors.has(color)).toBe(true);
  }
  // A dithered halo uses translucent fire colours (the "a" of rgba).
  expect([...colors].some((c) => String(c).startsWith("rgba(255,"))).toBe(true);
  for (const cell of calm) {
    expect(cell.x).toBeGreaterThanOrEqual(0);
    expect(cell.x).toBeLessThan(sauronEye.CURSOR_COLS);
    expect(cell.y).toBeGreaterThanOrEqual(0);
    expect(cell.y).toBeLessThan(sauronEye.CURSOR_ROWS);
  }
  // One colour per cell, no duplicates.
  expect(new Set(calm.map((c: any) => `${c.x},${c.y}`)).size).toBe(calm.length);
  // Excited widens the slit pupil and brightens the halo.
  const pupil = (cells: any[]) =>
    cells.filter((c) => c.color === "rgb(8,1,1)").length;
  expect(pupil(hot)).toBeGreaterThan(pupil(calm));
  const halos = (cells: any[]) =>
    cells
      .filter((c) => String(c.color).startsWith("rgba("))
      .map((c) => c.color)
      .join("|");
  expect(halos(hot)).not.toBe(halos(calm));
  // Deterministic, and the sprite leaves the grid corners empty.
  expect(sauronEye.cursorPixels(false)).toEqual(calm);
  expect(at(calm, 19, 21)).toBeUndefined();
  // The tip's halo may reach the grid corner, the far corners stay empty.
  expect(at(calm, 19, 0)).toBeUndefined();
  expect(at(calm, 18, 21)).toBeUndefined();
});

test("sauron eye holds the focus of a tap through the burst and lets go after", () => {
  // A tap has no hovering pointer behind it: it holds the spot long enough
  // for the burst (2 sweeps of 620ms) and the fade (260ms) to play out.
  expect(sauronEye.TAP_FOCUS_MS).toBeGreaterThan(2 * 620 + 260);
  expect(sauronEye.TAP_FOCUS_MS).toBeLessThanOrEqual(4000);
  expect(sauronEye.tapFocusHeld(3000, 2999)).toBe(true);
  expect(sauronEye.tapFocusHeld(3000, 0)).toBe(true);
  expect(sauronEye.tapFocusHeld(3000, 3000)).toBe(false);
  expect(sauronEye.tapFocusHeld(3000, 3001)).toBe(false);
  // 0 means no tap is held (mouse hover keeps its own pointer).
  expect(sauronEye.tapFocusHeld(0, 100)).toBe(false);
  expect(sauronEye.tapFocusHeld(null, 100)).toBe(false);
});
test("sauron eye sleeps through a light theme: closed, still and watching nothing", () => {
  expect(sauronEye.themeDormant("light")).toBe(true);
  expect(sauronEye.themeDormant({ mode: "light" })).toBe(true);
  expect(sauronEye.themeDormant(" Light ")).toBe(true);
  expect(sauronEye.themeDormant("dark")).toBe(false);
  expect(sauronEye.themeDormant({ mode: "dark" })).toBe(false);
  expect(sauronEye.themeDormant(null)).toBe(false);
  expect(sauronEye.themeDormant(undefined)).toBe(false);

  // Asleep: a frozen frame - the same at any time, no flames, no gaze.
  const asleepA = sauronEye.pixelEye({ state: "idle", timeMs: 0, asleep: true });
  const asleepB = sauronEye.pixelEye({
    state: "writing",
    timeMs: 5000,
    gazeX: 4,
    gazeY: 2,
    focus: true,
    asleep: true,
  });
  expect(Array.from(asleepA).join(",")).toBe(Array.from(asleepB).join(","));
  const colors = sauronEye.EYE_COLORS;
  const count = (grid: Uint8Array, wanted: number[]) =>
    Array.from(grid).filter((c) => wanted.includes(c)).length;
  // Closed lids: no pupil, no burning iris, no flames above the socket.
  const awake = sauronEye.pixelEye({ state: "idle", timeMs: 0 });
  expect(count(asleepA, [colors.pupil])).toBe(0);
  expect(count(asleepA, [colors.glow, colors.core, colors.mid, colors.outer]))
    .toBe(0);
  expect(count(awake, [colors.pupil])).toBeGreaterThan(0);
  expect(Array.from(asleepA).join(",")).not.toBe(Array.from(awake).join(","));
});

test("sauron eye hides while a host drawer, dialog or menu is open over the chat", () => {
  document.body.innerHTML = "<div class='messages-inner'></div>";
  const add = (tag: string, attrs: Record<string, string>, style = "") => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (style) el.setAttribute("style", style);
    document.body.append(el);
    return el;
  };
  expect(sauronEye.hostOverlayOpen(document)).toBe(false);

  // Settings / history / scheduler drawers and the docs and scheduler panels.
  for (const attr of [
    { "data-testid": "settings-screen" },
    { "data-testid": "sessions" },
    { "data-testid": "scheduler-drawer" },
    { class: "settings-dock-cluster" },
    { class: "docs-dock-cluster" },
    { role: "dialog" },
    { "aria-modal": "true" },
    { role: "menu" },
    { class: "confirm-dialog-backdrop" },
  ]) {
    const el = add("aside", attr as Record<string, string>);
    expect(sauronEye.hostOverlayOpen(document)).toBe(true);
    el.remove();
    expect(sauronEye.hostOverlayOpen(document)).toBe(false);
  }

  // Closed or hidden layers do not count.
  const shut = add("aside", { "data-testid": "settings-screen" }, "display: none");
  expect(sauronEye.hostOverlayOpen(document)).toBe(false);
  shut.remove();
  const wrapped = document.createElement("div");
  wrapped.hidden = true;
  wrapped.innerHTML = "<div role='dialog'></div>";
  document.body.append(wrapped);
  expect(sauronEye.hostOverlayOpen(document)).toBe(false);
  wrapped.remove();
  const dialog = add("dialog", {});
  expect(sauronEye.hostOverlayOpen(document)).toBe(false);
  dialog.setAttribute("open", "");
  expect(sauronEye.hostOverlayOpen(document)).toBe(true);
  dialog.remove();
  const aria = add("div", { role: "dialog", "aria-hidden": "true" });
  expect(sauronEye.hostOverlayOpen(document)).toBe(false);
  aria.remove();
  document.body.innerHTML = "";
});
