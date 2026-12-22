import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("groups recent sessions, localizes slots and scopes file previews", async () => {
  const slots = new Map();
  let locale = "en",
    localeChanged,
    chosen = "/new",
    opened;
  activate({
    signal: new AbortController().signal,
    i18n: {
      locale: () => locale,
      onChange: (fn) => {
        localeChanged = fn;
      },
    },
    ui: {
      registerSlot(spec) {
        slots.set(spec.id, spec);
        return { update: (changes) => Object.assign(spec, changes) };
      },
    },
    sessions: {
      list: async (options) => {
        assert.deepEqual(options, { limit: 100, archive: "exclude" });
        return [
          {
            id: "s1",
            title: "First",
            pinned: true,
            cwd: "/repo",
            turnActive: true,
          },
          { id: "s2", cwd: "/other" },
        ];
      },
    },
    workspace: {
      pickFolder: async () => chosen,
      open: async (path) => {
        opened = path;
      },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const context = {
    sessionId: "s1",
    workspace: "/repo",
    branch: "main",
    runningTasks: 2,
    changes: [
      { path: "a.js", status: "modified", additions: 2, deletions: 1 },
      { path: "gone", status: "deleted", additions: 0, deletions: 1 },
    ],
  };
  const projects = slots.get("projects").view(context);
  assert.equal(
    projects.find((row) => row.title === "Pinned").items[0].active,
    true,
  );
  assert.equal(
    projects.find((row) => row.title === "Pinned").items[0].detail,
    "Running",
  );
  await projects.find((row) => row.label === "Choose project").action();
  assert.equal(opened, "/new");
  chosen = null;
  await projects.find((row) => row.label === "Choose project").action();
  assert.equal(opened, "/new");
  const review = slots.get("review").view(context);
  assert.equal(review.find((row) => row.label === "gone").disabled, true);
  review.find((row) => row.label === "a.js").action.prepare();
  assert.deepEqual(slots.get("preview").view(context).at(-1), {
    type: "file",
    path: "a.js",
  });
  assert.deepEqual(slots.get("preview").view({ sessionId: "s2" }), []);
  locale = "ru";
  localeChanged();
  assert.equal(slots.get("projects").title, "Проекты");
  assert.ok(
    slots
      .get("projects")
      .view(context)
      .some((row) => row.title === "Закреплённые"),
  );
});
