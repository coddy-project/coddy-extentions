/// <reference types="vitest/jsdom" />
import { activate as activatePackage } from "../test/runtime";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { ExtensionRuntime, type ExtensionEntry } from "coddy-runtime";
import { composerBridge } from "coddy-composer-bridge";
// @ts-expect-error - JavaScript example, no generated declaration module
import * as chatComments from "./main.js";

const ID = "chat-comments";
const KEY = "coddy.chat-comments.v1:";
const runtimes: ExtensionRuntime[] = [];

function entry(): ExtensionEntry {
  const source = readFileSync(`${ID}/main.js`, "utf8");
  return {
    ...(JSON.parse(readFileSync(`${ID}/manifest.json`, "utf8")) as Record<
      string,
      unknown
    >),
    sha256: `package-${ID}`,
    entry_sha256: createHash("sha256").update(source).digest("hex"),
    enabled: true,
  } as ExtensionEntry;
}

beforeEach(() => {
  // Node 26 can shadow jsdom's storage with an unavailable global.
  vi.stubGlobal("localStorage", jsdom.window.localStorage);
  // jsdom has no layout engine. Supply a visible line for comment badges.
  const line = new DOMRect(10, 10, 120, 20);
  Object.assign(Range.prototype, {
    getClientRects: () => [line],
    getBoundingClientRect: () => line,
  });
});

function stack(posted?: string[]) {
  vi.stubGlobal("crypto", webcrypto);
  URL.createObjectURL = vi.fn(() => `blob:${ID}`);
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/v1/responses") && init?.body) {
        const body = JSON.parse(String(init.body)) as { input?: string };
        posted?.push(body.input ?? "");
        return Response.json({});
      }
      if (url.includes("main.js"))
        return new Response(readFileSync(`${ID}/main.js`, "utf8"));
      if (url.includes("style.css"))
        return new Response(readFileSync(`${ID}/style.css`, "utf8"));
      if (url.includes("/coddy/info"))
        return Response.json({
          version: "1.5.0",
          extension_features: [
            "ui.pages",
            "composer.controls",
            "theme.tokens",
            "theme.color",
            "sessions.normalized",
            "hooks.run",
          ],
        });
      if (url.includes("/coddy/")) return Response.json({});
      return new Response("");
    }),
  );
  return new ExtensionRuntime(vi.fn(), async () => chatComments);
}

async function activate(posted?: string[]) {
  const runtime = stack(posted);
  await runtime.reconcile([entry()]);
  expect(runtime.snapshot().errors[ID]).toBeUndefined();
  runtimes.push(runtime);
  return runtime;
}

function transcript(text: string) {
  document.body.innerHTML = `
    <div class="messages-inner">
      <div data-row-id="row-1">
        <h2>Install</h2>
        <p id="target">${text}</p>
      </div>
    </div>
    <div class="composer-card"></div>
  `;
}

function selectTarget() {
  const node = document.querySelector("#target")!.firstChild!;
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

function stored(session: string) {
  return JSON.parse(localStorage.getItem(KEY + session) || "[]") as unknown[];
}

function mountComposer() {
  const area = document.createElement("textarea");
  area.id = "composer";
  document.body.append(area);
  const button = document.createElement("button");
  button.id = "btn-send";
  document.body.append(button);
  let draft = "";
  const setDraft = (text: string) => {
    draft = text;
    area.value = text;
  };
  composerBridge.report({
    getText: () => draft,
    setText: setDraft,
    insertText: (text: string) => setDraft(draft + text),
    attachFiles: () => {},
    getMode: () => "agent",
    setMode: () => {},
    getModel: () => "",
    setModel: () => {},
    getReasoning: () => "",
    setReasoning: () => {},
    getPermissionMode: () => "",
    textarea: area,
  });
  button.addEventListener("click", () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    void fetch("/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "agent", input: text, stream: true }),
    });
  });
  area.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      button.click();
    }
  });
  return { area, button, getDraft: () => draft, setDraft };
}

function createComment(body: string) {
  selectTarget();
  return vi
    .waitFor(() => expect(document.querySelector(".cc-toolbar")).toBeTruthy())
    .then(() => {
      (document.querySelector(".cc-toolbar") as HTMLElement).click();
      const input = document.querySelector(".cc-input") as HTMLTextAreaElement;
      input.value = body;
      (document.querySelector(".cc-btn-primary") as HTMLElement).click();
    });
}

afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  jsdom.window.localStorage.clear();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  window.location.hash = "";
});

test("a comment survives a reload and stays with its own chat", async () => {
  window.location.hash = "#/s/sess_a";
  transcript("Coddy keeps the comments of a chat");
  const first = await activate();

  selectTarget();
  await vi.waitFor(() =>
    expect(document.querySelector(".cc-toolbar")).toBeTruthy(),
  );
  (document.querySelector(".cc-toolbar") as HTMLElement).click();
  const input = document.querySelector(".cc-input") as HTMLTextAreaElement;
  expect(input).toBeTruthy();
  input.value = "This paragraph needs a source";
  (document.querySelector(".cc-btn-primary") as HTMLElement).click();

  await vi.waitFor(() => expect(document.querySelector(".cc-chip")).toBeTruthy());
  expect(stored("sess_a")).toHaveLength(1);
  const [saved] = stored("sess_a") as Array<{ context?: string; body?: string }>;
  expect(saved.context).toBe("Install");
  expect(saved.body).toBe("This paragraph needs a source");

  // A reload is a new runtime over the same storage.
  first.stop();
  runtimes.splice(runtimes.indexOf(first), 1);
  document.body.innerHTML = "";
  transcript("Coddy keeps the comments of a chat");
  const second = await activate();
  await vi.waitFor(() => expect(document.querySelector(".cc-chip")).toBeTruthy());

  // Another chat holds no comments; coming back restores them.
  window.location.hash = "#/s/sess_b";
  second.events.emit("tabChanged", {
    from: "#/s/sess_a",
    to: "#/s/sess_b",
    sessionId: "sess_b",
  });
  await vi.waitFor(() =>
    expect(document.querySelector(".cc-chip")).toBeFalsy(),
  );
  window.location.hash = "#/s/sess_a";
  second.events.emit("tabChanged", {
    from: "#/s/sess_b",
    to: "#/s/sess_a",
    sessionId: "sess_a",
  });
  await vi.waitFor(() => expect(document.querySelector(".cc-chip")).toBeTruthy());
});

test("the comment icon goes away when the selection is dropped", async () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(`${ID}/style.css`, "utf8");
  document.head.append(style);
  window.location.hash = "#/s/sess_a";
  transcript("Some text to comment on");
  await activate();
  selectTarget();
  await vi.waitFor(() =>
    expect(document.querySelector(".cc-toolbar")).toBeTruthy(),
  );
  const toolbar = document.querySelector(".cc-toolbar") as HTMLElement;
  expect(toolbar.hidden).toBe(false);
  expect(getComputedStyle(toolbar).display).not.toBe("none");

  // The browser may still report the old selection after a click elsewhere:
  // the icon must stay hidden for it.
  document.body.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
  );
  expect(toolbar.hidden).toBe(true);
  expect(getComputedStyle(toolbar).display).toBe("none");
  document.dispatchEvent(new Event("selectionchange"));
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(toolbar.hidden).toBe(true);
  expect(getComputedStyle(toolbar).display).toBe("none");
});

test("the comment icon stays while the editor is open", async () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(`${ID}/style.css`, "utf8");
  document.head.append(style);
  window.location.hash = "#/s/sess_a";
  transcript("Some text to comment on");
  await activate();
  selectTarget();
  await vi.waitFor(() =>
    expect(document.querySelector(".cc-toolbar")).toBeTruthy(),
  );
  const toolbar = document.querySelector(".cc-toolbar") as HTMLElement;

  // Opening the editor keeps the icon at the selection.
  toolbar.click();
  expect(document.querySelector(".cc-input")).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(toolbar.hidden).toBe(false);
  expect(getComputedStyle(toolbar).display).not.toBe("none");

  // A press inside the editor and a collapsed selection do not hide it
  // while the window is open.
  const input = document.querySelector(".cc-input") as HTMLTextAreaElement;
  input.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
  );
  window.getSelection()!.removeAllRanges();
  document.dispatchEvent(new Event("selectionchange"));
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(document.querySelector(".cc-input")).toBeTruthy();
  expect(toolbar.hidden).toBe(false);
  expect(getComputedStyle(toolbar).display).not.toBe("none");

  // Closing the editor without a selection hides the icon again.
  (document.querySelector(".cc-btn:not(.cc-btn-primary)") as HTMLElement).click();
  await vi.waitFor(() => expect(document.querySelector(".cc-input")).toBeFalsy());
  await vi.waitFor(() => expect(toolbar.hidden).toBe(true));
  expect(getComputedStyle(toolbar).display).toBe("none");
});

test("comments are sent with the prompt on send, never into the field", async () => {
  window.location.hash = "#/s/sess_a";
  transcript("Coddy keeps the comments of a chat");
  const composer = mountComposer();
  const posted: string[] = [];
  await activate(posted);

  // A new comment leaves the field exactly as the operator typed it.
  await createComment("Непонятная фраза");
  await vi.waitFor(() => expect(stored("sess_a")).toHaveLength(1));
  composer.setDraft("Мой вопрос");
  expect(composer.getDraft()).toBe("Мой вопрос");
  expect(composer.area.value).toBe("Мой вопрос");

  // The send button puts the block into the request and clears the comments.
  composer.button.click();
  await vi.waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toContain("<coddy-comment>");
  expect(posted[0]).toContain("Непонятная фраза");
  expect(posted[0]).toContain("Мой вопрос");
  await vi.waitFor(() => expect(stored("sess_a")).toHaveLength(0));

  // Enter does the same.
  await createComment("Ещё один комментарий");
  await vi.waitFor(() => expect(stored("sess_a")).toHaveLength(1));
  composer.setDraft("Второй вопрос");
  composer.area.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    }),
  );
  await vi.waitFor(() => expect(posted).toHaveLength(2));
  expect(posted[1]).toContain("<coddy-comment>");
  expect(posted[1]).toContain("Ещё один комментарий");
  expect(posted[1]).toContain("Второй вопрос");
  await vi.waitFor(() => expect(stored("sess_a")).toHaveLength(0));
});

test("chat-comments activates with its shipped manifest", async () => {
  await activatePackage("chat-comments");
});
