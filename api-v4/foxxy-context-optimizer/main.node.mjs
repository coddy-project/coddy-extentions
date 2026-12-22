import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("routes submissions and ignores stale context responses", async () => {
  let submit, slot, catalog;
  const profiles = [],
    descriptions = [],
    events = new Map(),
    pending = new Map();
  const deferred = (id, kind) =>
    new Promise((resolve) => pending.set(id + kind, resolve));
  const started = activate({
    tools: {
      configureCatalog: (v) => {
        catalog = v;
      },
      describe: (...v) => descriptions.push(v),
    },
    prompts: { registerProfile: (v) => profiles.push(v) },
    composer: {
      beforeSubmit: (fn) => {
        submit = fn;
      },
    },
    i18n: { locale: () => "en", onChange() {} },
    signal: new AbortController().signal,
    context: {
      breakdown: (id) => deferred(id, "context"),
      cacheStats: (id) => deferred(id, "usage"),
    },
    ui: {
      registerSlot: (spec) => {
        slot = spec;
        return { update: (v) => Object.assign(spec, v) };
      },
    },
    events: { on: (name, fn) => events.set(name, fn) },
    sessions: { current: () => "old" },
  });
  assert.equal(catalog.strategy, "lazy");
  assert.deepEqual(descriptions.map(([name]) => name).sort(), [
    "glob",
    "grep",
    "read",
  ]);
  assert.deepEqual(
    profiles.map((p) => p.id),
    ["light-chat", "focused-code", "lookup"],
  );
  function route(text, workspaceTab) {
    const result = {};
    submit({
      text,
      workspaceTab,
      tools: {
        disableAll: () => {
          result.disabled = true;
        },
        allowOnly: (v) => {
          result.allowed = v;
        },
      },
      setPromptProfile: (v) => {
        result.profile = v;
      },
    });
    return result;
  }
  assert.deepEqual(route("#CHAT hello"), {
    disabled: true,
    profile: "light-chat",
  });
  assert.deepEqual(route("hello", "project-desk/chat"), {
    disabled: true,
    profile: "light-chat",
  });
  assert.deepEqual(route("#lookup file"), {
    allowed: ["read", "grep", "glob"],
    profile: "lookup",
  });
  assert.deepEqual(route("#lookupExtra"), { profile: "focused-code" });
  const newer = events.get("tabChanged")({ sessionId: "new" });
  pending.get("newcontext")({ windowUsage: 42, toolDefinitions: 2, mcp: 3 });
  pending.get("newusage")({ inputTokens: 10 });
  await newer;
  pending.get("oldcontext")({ windowUsage: 99 });
  pending.get("oldusage")({ inputTokens: 99 });
  await started;
  assert.ok(
    slot.view({ sessionId: "new" }).some((row) => row.text === "Window · 42"),
  );
  assert.ok(
    slot
      .view({ sessionId: "new" })
      .some((row) => row.text === "Tool estimate · 5"),
  );
  assert.ok(
    slot.view({ sessionId: "old" }).some((row) => row.text === "Window · —"),
  );
  assert.deepEqual(slot.view({}), []);
});
