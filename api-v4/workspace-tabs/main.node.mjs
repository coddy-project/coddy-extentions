import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("registers scoped tabs and replaces a tab only after choosing a folder", async () => {
  const registrations = [],
    menus = [],
    writes = [],
    actions = [];
  let picked = null;
  await activate({
    workspace: {
      current: async () => ({ path: "/current" }),
      listRecent: async () => [{ path: "/current" }, { path: "/recent" }],
      pickFolder: async () => picked,
    },
    settings: {
      get: async (id) => (id === "code" ? "/saved" : null),
      set: async (...args) => writes.push(args),
    },
    i18n: { locale: () => "ru" },
    tabs: {
      register(spec) {
        registrations.push(spec);
        return {
          remove() {
            actions.push("remove:" + spec.id);
          },
          async activate() {
            actions.push("activate:" + spec.workspace);
          },
        };
      },
    },
    ui: { registerMenuItem: (spec) => menus.push(spec) },
  });
  assert.equal(registrations[0].workspace, "/saved");
  assert.equal(registrations[1].workspace, "/recent");
  assert.ok(registrations[0].tools.includes("edit"));
  assert.ok(!registrations[1].tools.includes("edit"));
  assert.ok(registrations[1].tools.includes("websearch"));
  assert.match(menus[0].title, /Выбрать папку/);
  await menus[0].onSelect();
  assert.equal(registrations.length, 2);
  assert.deepEqual(writes, []);
  picked = "/new";
  await menus[0].onSelect();
  assert.deepEqual(writes, [["code", "/new"]]);
  assert.equal(registrations[2].workspace, "/new");
  assert.deepEqual(actions, ["remove:code", "activate:/new"]);
});
