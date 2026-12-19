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
import * as turnNavigator from "../turn-navigator/main.js";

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
  "turn-navigator": turnNavigator,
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

test("turn navigator lists prompt, goal and hidden wake turns with host numbering", () => {
  const messages = [
    { role: "user", content: "First prompt", created_at: "2026-12-19T09:00:00Z" },
    { role: "assistant", content: "Working", plan_document: { slug: "plan" } },
    { role: "user", content: "Compaction", compaction_summary: true },
    { role: "user", content: "Woken", background_wake: [{ id: "t1" }] },
    { role: "assistant", content: "Continuing" },
    { role: "user", content: "Goal prompt", goal_turn: { kind: "kickoff", objective: "Ship the migration" } },
    { role: "assistant", content: "Goal body" },
    { role: "user", content: "Third prompt", content2: "" },
    { role: "user", content: "Foreign goal prompt", goal_turn: { objective: "No kind" } },
  ];
  const turns = turnNavigator.turnsFromPage(messages, { offset: 10, turnsBefore: 4, total: 20, userRowsBefore: 4 });
  expect(turns.map((t) => t.turn)).toEqual([5, 7, 8, 9]);
  expect(turns.map((t) => t.kind)).toEqual(["user", "goal", "user", "user"]);
  expect(turns[0]).toMatchObject({ rowId: "u_5", messageIndex: 10, preview: "First prompt", marks: ["plan"] });
  expect(turns[1]).toMatchObject({ rowId: "goal_7", preview: "Ship the migration" });
  expect(turns[2].rowId).toBe("u_8");
  expect(turns[3].rowId).toBe("u_9");
});

test("turn navigator previews strip attachment markup and clip long text", () => {
  expect(turnNavigator.previewFromText("  <coddy_attachment path=\"a\" /> Fix   the tests\nnow  ")).toBe("Fix the tests now");
  const long = turnNavigator.previewFromText("a".repeat(50), 12);
  expect(long).toHaveLength(12);
  expect(long.endsWith("…")).toBe(true);
  expect(turnNavigator.previewFromText("")).toBe("");
});

test("turn navigator merges overlapping pages and dedupes by turn", () => {
  const newer = {
    messages: [{ role: "user", content: "Second" }, { role: "user", content: "Third" }],
    window: { offset: 4, total: 6, turnsBefore: 1 },
  };
  const older = {
    messages: [{ role: "user", content: "First" }, { role: "user", content: "Second" }],
    window: { offset: 0, total: 6, turnsBefore: 0 },
  };
  const merged = turnNavigator.mergeTurnPages([newer, older]);
  expect(merged.map((t) => t.turn)).toEqual([1, 2, 3]);
  expect(merged.map((t) => t.preview)).toEqual(["First", "Second", "Third"]);
});

test("turn navigator compacts the rail track and fits it to the available room", () => {
  expect(turnNavigator.railTrackHeight(8, 600)).toBe(192);
  expect(turnNavigator.railTrackHeight(16, 600)).toBe(320);
  expect(turnNavigator.railTrackHeight(1, 600)).toBe(96);
  expect(turnNavigator.railTrackHeight(40, 600)).toBe(360);
  expect(turnNavigator.railTrackHeight(16, 150)).toBe(114);
  expect(turnNavigator.railTrackHeight(8, undefined)).toBe(192);
});

test("turn navigator keeps single ticks for short chats and groups dense rails", () => {
  const make = (n) =>
    Array.from({ length: n }, (_, i) => ({ turn: i + 1, messageIndex: i * 2 }));
  const short = turnNavigator.railTickGroups(make(8), 16, 192);
  expect(short).toHaveLength(8);
  expect(short.every((g) => g.count === 1)).toBe(true);
  expect(short[3]).toMatchObject({ start: 3, end: 4, count: 1 });
  expect(short[3].fraction).toBeCloseTo(6 / 16);
  const dense = turnNavigator.railTickGroups(make(500), 1000, 360);
  expect(dense).toHaveLength(40);
  expect(dense[0].start).toBe(0);
  expect(dense[dense.length - 1].end).toBe(500);
  for (let i = 1; i < dense.length; i++) {
    expect(dense[i].start).toBe(dense[i - 1].end);
    expect(dense[i].count).toBeGreaterThan(1);
  }
  expect(turnNavigator.railTickGroups(make(1), 1, 96)).toMatchObject([
    { start: 0, end: 1, count: 1 },
  ]);
});

test("turn navigator rail fractions and tick cells stay inside the track", () => {
  const turns = [
    { messageIndex: 0 },
    { messageIndex: 5 },
    { messageIndex: 9 },
  ];
  const fractions = turnNavigator.railFractions(turns, 10);
  expect(fractions).toEqual([0, 0.5, 0.9]);
  const cells = turnNavigator.tickCells(fractions, 400);
  expect(cells[0].top).toBe(0);
  expect(cells[cells.length - 1].top + cells[cells.length - 1].height).toBe(400);
  for (let i = 1; i < cells.length; i++) {
    expect(cells[i].top).toBeGreaterThanOrEqual(cells[i - 1].top + cells[i - 1].height);
  }
  for (const cell of cells) {
    expect(cell.center).toBeGreaterThanOrEqual(10);
    expect(cell.center).toBeLessThanOrEqual(390);
    expect(cell.height).toBeGreaterThanOrEqual(1);
  }
});

test("turn navigator reads host turns from row ids and Alt+Arrow directions", () => {
  expect(turnNavigator.parseRowTurn("u_4")).toBe(4);
  expect(turnNavigator.parseRowTurn("goal_12")).toBe(12);
  expect(turnNavigator.parseRowTurn("wake_2")).toBe(2);
  expect(turnNavigator.parseRowTurn("as_7_m163")).toBe(7);
  expect(turnNavigator.parseRowTurn("th_4_m259")).toBe(4);
  expect(turnNavigator.parseRowTurn("tc_call_abc")).toBeNull();
  expect(turnNavigator.hotkeyDirection({ altKey: true, code: "ArrowUp" })).toBe("prev");
  expect(turnNavigator.hotkeyDirection({ altKey: true, code: "ArrowDown" })).toBe("next");
  expect(turnNavigator.hotkeyDirection({ altKey: true, ctrlKey: true, code: "ArrowUp" })).toBeNull();
  expect(turnNavigator.hotkeyDirection({ altKey: false, code: "ArrowUp" })).toBeNull();
});

test("turn navigator reads page windows and message times defensively", () => {
  expect(turnNavigator.windowFromRaw(undefined, 3)).toEqual({
    offset: 0,
    total: 3,
    turnsBefore: 0,
    userRowsBefore: 0,
  });
  expect(
    turnNavigator.windowFromRaw(
      { offset: 50, total: 120, turnsBefore: 7, userRowsBefore: 8 },
      50,
    ),
  ).toEqual({ offset: 50, total: 120, turnsBefore: 7, userRowsBefore: 8 });
  expect(
    turnNavigator.windowFromRaw(
      { offset: 10, total: 5, turnsBefore: -1, userRowsBefore: "x" },
      20,
    ),
  ).toEqual({ offset: 10, total: 30, turnsBefore: 0, userRowsBefore: 0 });
  expect(turnNavigator.clockOf("2026-12-19T09:05:00Z")).toMatch(
    /^\d{2}:\d{2}$/,
  );
  expect(turnNavigator.clockOf("not a date")).toBe("");
  expect(turnNavigator.clockOf(undefined)).toBe("");
});
