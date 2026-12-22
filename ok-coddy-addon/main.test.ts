import { test, vi, expect } from "vitest";
import { activate, entry, runtimes, transport } from "../test/runtime";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { ExtensionRuntime } from "coddy-runtime";

test("ok-coddy-addon activates with its shipped manifest", async () => {
  await activate("ok-coddy-addon");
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
    async (url) =>
      url === "blob:ok-coddy"
        ? import("../ok-coddy/main.js")
        : import("./main.js"),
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
  const addonSize = readFileSync("ok-coddy-addon/main.js", "utf8").length;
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
