import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("Project Desk switches folders, pages chats and scopes file previews", async () => {
  const slots = new Map(),
    events = new Map(),
    tabs = new Map();
  let selected, opened, navigation;
  const sessions = Array.from({ length: 82 }, (_, i) => ({
    title: "Conversation " + i,
    id: "s" + i,
    cwd: "/repo/" + i,
    workspaceTab: "project-desk/chat",
    pinned: i === 1,
    tags: [],
    updatedAt: "2026-01-02T03:04:05Z",
  }));
  await activate({
    signal: new AbortController().signal,
    i18n: { locale: () => "en", onChange() {} },
    ui: {
      configureNavigation(options) {
        navigation = options;
        return {
          remove() {
            navigation = undefined;
          },
        };
      },
      registerSlot(spec) {
        slots.set(spec.id, spec);
        return { update: (changes) => Object.assign(spec, changes) };
      },
    },
    workspace: {
      current: async () => ({ path: "/repo/0" }),
      listRecent: async () => [{ path: "/empty" }],
      pickFolder: async () => null,
    },
    sessions: {
      list: async ({ offset, limit }) => sessions.slice(offset, offset + limit),
    },
    tabs: {
      current: () => selected,
      register(spec) {
        assert.ok(!tabs.has(spec.id));
        const key = "project-desk/" + spec.id;
        const handle = {
          ...spec,
          key,
          remove() {
            tabs.delete(spec.id);
          },
          async newSession() {
            selected = handle;
            opened = null;
          },
          async openSession(id) {
            selected = handle;
            opened = id;
          },
        };
        tabs.set(spec.id, handle);
        return handle;
      },
    },
    events: { on: (name, fn) => events.set(name, fn) },
  });
  assert.deepEqual(tabs.get("chat").tools, []);
  assert.equal(tabs.get("code").tools, undefined);
  const ctx = {
    workspace: "/repo/0",
    sessionId: "s0",
    changes: [{ path: "a.js", additions: 3, deletions: 1, status: "modified" }],
  };
  const left = () => slots.get("projects").view(ctx);
  const right = () => slots.get("details").view(ctx);
  const pick = (items, label) => items.find((item) => item.label === label);
  const group = (name) => left().find((item) => item.title === name);
  assert.deepEqual(navigation, { hideRail: true, hideDefaultTab: true });
  pick(left(), "Show Coddy navigation").action();
  assert.equal(navigation, undefined);
  pick(left(), "Hide Coddy navigation").action();
  assert.deepEqual(navigation, { hideRail: true, hideDefaultTab: true });
  assert.equal(group("Pinned").items[0].label, "Conversation 1");
  await group("2").items[0].action();
  assert.equal(opened, "s2");
  assert.equal(selected.workspace, "/repo/2");
  assert.equal(tabs.get("code").workspace, "/repo/2");
  selected = tabs.get("code");
  await group("3").create.run();
  assert.equal(opened, null);
  assert.equal(selected.id, "code");
  assert.equal(selected.workspace, "/repo/3");
  await pick(left(), "Older conversations").action();
  assert.equal(group("81").items.length, 1);
  assert.equal(pick(left(), "Older conversations"), undefined);
  await pick(left(), "Newer conversations").action();
  assert.ok(group("1"));
  pick(left(), "Hide details").action();
  assert.deepEqual(right(), []);
  pick(left(), "Show details").action();
  pick(right(), "a.js").action();
  assert.equal(right().at(-1).type, "file");
  await events.get("tabChanged")({ sessionId: "s0" });
  assert.ok(!right().some((item) => item.type === "file"));
});
