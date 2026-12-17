import { afterEach, expect, test, vi } from "vitest";
import { activate } from "../dashboard-summary/main.js";

function setup() {
  let listener;
  const messages = {};
  const handle = () => ({ remove: vi.fn() });
  const coddy = {
    i18n: {
      registerMessages: (locale, dict) => { messages[locale] = dict; return handle(); },
      t: (key) => messages.en[key], onChange: () => handle(),
    },
    settings: { registerField: vi.fn(handle), renameRow: vi.fn(handle), get: vi.fn().mockResolvedValue("") },
    ui: { onAnchor: vi.fn((name, fn) => { listener = fn; return handle(); }) },
  };
  const dispose = activate(coddy);
  return { coddy, mount: listener, dispose };
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("mount counts attention statuses and refreshes only on click", async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ sessions: [{ status: "waiting" }, { status: "error" }, { status: "working" }] }) });
  vi.stubGlobal("fetch", fetch);
  const { coddy, mount, dispose } = setup();
  expect(coddy.ui.onAnchor).toHaveBeenCalledWith("dashboard.toolbar", expect.any(Function));
  expect(coddy.settings.registerField).toHaveBeenCalledWith(expect.objectContaining({ id: "summary-label", section: "dashboard" }));
  expect(coddy.settings.renameRow).toHaveBeenCalledWith("dashboard", "refresh_interval_seconds", expect.any(String));
  const box = document.createElement("div");
  mount(box);
  await vi.waitFor(() => expect(box.textContent).toContain("Needs attention: 2"));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe("/coddy/dashboard?all=true");
  box.querySelector("button").click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  mount(null);
  expect(box.children).toHaveLength(0);
  dispose();
});

test("failed requests can be retried", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) });
  vi.stubGlobal("fetch", fetch);
  const { mount, dispose } = setup();
  const box = document.createElement("div");
  mount(box);
  await vi.waitFor(() => expect(box.textContent).toContain("Unavailable"));
  box.querySelector("button").click();
  await vi.waitFor(() => expect(box.textContent).toContain("Needs attention: 0"));
  dispose();
});

test("unmount aborts a pending request and ignores its result", async () => {
  let resolve;
  const fetch = vi.fn(() => new Promise((done) => { resolve = done; }));
  vi.stubGlobal("fetch", fetch);
  const { mount, dispose } = setup();
  const box = document.createElement("div");
  mount(box);
  const signal = fetch.mock.calls[0][1].signal;
  mount(null);
  expect(signal.aborted).toBe(true);
  resolve({ ok: true, json: async () => ({ sessions: [{ status: "error" }] }) });
  await Promise.resolve();
  expect(box.children).toHaveLength(0);
  dispose();
});
