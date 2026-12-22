import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("Review scopes a checklist to a marked send, even with no provider", async () => {
  let capture,
    api,
    draft = "check",
    opened,
    slot;
  const coddy = {
    i18n: { locale: () => "en" },
    namespaces: {
      get(name, { owner }) {
        assert.equal(name, "foxxycode");
        assert.equal(owner, "foxxycode-api");
        return api;
      },
    },
    workspace: { current: async () => ({ path: "/repo" }) },
    tabs: {
      register(spec) {
        assert.equal(spec.workspace, "/repo");
        assert.deepEqual(spec.tools, ["read", "glob", "grep", "print_tree"]);
        return {
          key: "review-desk/review",
          listSessions: async () => [{ id: "latest" }],
          openSession: async (id) => {
            opened = id;
          },
        };
      },
      current: () => ({ key: "review-desk/review" }),
      onDidChange() {},
    },
    composer: {
      getText: () => draft,
      setText: (text) => {
        draft = text;
      },
      beforeSubmit: (fn) => {
        capture = fn;
      },
    },
    ui: {
      registerSlot: (spec) => {
        slot = spec;
      },
    },
  };
  await activate(coddy);
  const [, latest, mark] = slot.view();
  await latest.action();
  assert.equal(opened, "latest");
  mark.action();
  mark.action();
  assert.equal(draft, "#review check");
  const contexts = [];
  const send = (text, workspace, signal = new AbortController().signal) =>
    capture({
      text,
      workspace,
      signal,
      attachContext: (s) => contexts.push(s),
    });
  await send(draft, "/other");
  await send("#reviewer", "/repo");
  assert.equal(contexts.length, 0);
  await send(draft, "/repo");
  assert.match(contexts[0], /missing tests/);
  api = { crypto: { sha256: async (text) => text + " digest" } };
  await send(draft, "/repo");
  assert.match(contexts[1], /#review check digest/);
  await assert.rejects(send(draft, "/repo", AbortSignal.abort()));
  assert.equal(contexts.length, 2);
});
