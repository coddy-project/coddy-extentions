import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("Editor Review forwards native decisions and only offers undo for saved edits", async (t) => {
  await activate({}); // No editor installed.
  let adapter,
    undo,
    version = 1,
    text = "before";
  const host = {
    workspace: "/repo",
    snapshot: async () => ({ text, version, dirty: false, exists: true }),
    review: async () => "reject",
    async compareAndSave(edit) {
      assert.equal(edit.path, "/repo/file");
      assert.equal(edit.undoGroup, "s/t");
      if (edit.expectedVersion !== version) throw new Error("conflict");
      text = edit.text;
      version++;
    },
    async undo(workspace, group) {
      assert.equal(workspace, "/repo");
      assert.equal(group, "s/t");
      text = "before";
      version++;
    },
  };
  globalThis.coddyExampleEditor = host;
  t.after(() => {
    delete globalThis.coddyExampleEditor;
  });
  await activate({
    workspace: { bind: async (path) => assert.equal(path, "/repo") },
    ide: {
      registerEditor(id, impl) {
        assert.equal(id, "native");
        adapter = impl;
        return { undo: impl.undo };
      },
    },
    i18n: { locale: () => "en" },
    ui: {
      registerMenuItem: (item) => {
        undo = item.onSelect;
      },
    },
  });
  const edit = {
    workspace: "/repo",
    preview: { path: "/repo/file", after: "after" },
    expectedVersion: 1,
    undoGroup: "s/t",
    deadline: Date.now() + 60000,
    signal: new AbortController().signal,
  };
  assert.equal(await adapter.showDiff(edit), "reject");
  await assert.rejects(adapter.applyEdit({ ...edit, deadline: 0 }));
  await assert.rejects(
    adapter.applyEdit({ ...edit, expectedVersion: 0 }),
    /conflict/,
  );
  await undo();
  assert.equal(version, 1);
  host.review = async () => "accept";
  assert.equal(await adapter.showDiff(edit), "accept");
  await adapter.applyEdit(edit);
  assert.equal((await adapter.readDocument("/repo/file")).text, "after");
  await undo();
  await undo();
  assert.equal(text, "before");
  assert.equal(version, 3);
});
