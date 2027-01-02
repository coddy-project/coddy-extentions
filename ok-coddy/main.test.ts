import { test, vi, expect } from "vitest";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { ExtensionRuntime } from "coddy-runtime";
import { entry, runtimes } from "../test/runtime";

function sse(text: string) {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode(`event: response.output_text.delta\ndata: ${JSON.stringify({ delta: text })}\n\n`));
      c.enqueue(enc.encode('event: response.completed\ndata: {"response":{"status":"completed"}}\n\n'));
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function bootWithFetch(onResponse: (url: string, body: any, headers: Record<string, string>) => Response) {
  const calls: { url: string; method: string; body: any; headers: Record<string, string> }[] = [];
  vi.stubGlobal("crypto", webcrypto);
  const sessionRows: any[] = [{ id: "sess_p", title: "Main", cwd: "/proj", tags: [] }];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const headers = (init?.headers || {}) as Record<string, string>;
    calls.push({ url, method, body, headers });
    if (url.includes("/coddy/sessions/") && method === "POST" && url.endsWith("/workspace")) {
      const id = decodeURIComponent(url.split("/coddy/sessions/")[1]!.split("/")[0]!);
      sessionRows.push({ id, title: "Sub", cwd: body.path || "/proj", tags: [] });
      return Response.json({ id, path: body.path });
    }
    if (url.includes("/coddy/sessions") && method === "GET") return Response.json({ items: sessionRows });
    if (url.includes("/coddy/sessions/") && method === "PATCH") return Response.json({ id: "patched" });
    if (url.includes("main.js")) return new Response(readFileSync("ok-coddy/main.js", "utf8"));
    if (url.includes("style.css")) return new Response(readFileSync("ok-coddy/style.css", "utf8"));
    if (url.includes("/coddy/info")) return Response.json({ version: "1.5.79", extension_features: ["composer.controls"] });
    if (url.includes("/coddy/config")) return Response.json({ extension_values: {} });
    if (url.endsWith("/v1/models")) return Response.json({ data: [{ id: "kimi/kimi-for-coding" }, { id: "ask", profile: true }] });
    return onResponse(url, body, headers);
  }));
  window.location.hash = "#s/sess_p";
  URL.createObjectURL = vi.fn(() => "blob:ok-coddy");
  URL.revokeObjectURL = vi.fn();

  const runtime = new ExtensionRuntime(vi.fn(), async () => import("./main.js"));
  runtimes.push(runtime);
  await runtime.reconcile([entry("ok-coddy")]);
  expect(runtime.snapshot().errors).toEqual({});

  document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", altKey: true, shiftKey: true, bubbles: true }));
  const overlay = runtime.snapshot().overlays.find((o) => o.key === "ok-coddy/mini-chat")!;
  expect(overlay).toBeDefined();
  const box = document.createElement("div");
  document.body.append(box);
  const cleanup = overlay.mount(box, overlay.api) as (() => void) | undefined;
  await vi.waitFor(() => expect(box.querySelector(".okc-root")).not.toBeNull());
  return { box, calls, cleanup: () => { cleanup?.(); box.remove(); } };
}

test("ok-coddy activates with its shipped manifest", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    String(url).includes("main.js")
      ? new Response(readFileSync("ok-coddy/main.js", "utf8"))
      : String(url).includes("/coddy/info")
        ? Response.json({ version: "1.5.79", extension_features: ["composer.controls"] })
        : Response.json({ extension_values: {} }),
  ));
  const { activate: runtimeActivate } = await import("../test/runtime");
  await runtimeActivate("ok-coddy");
});

test("/btw calls a concrete model without touching session history and cleans up on unmount", async () => {
  const { box, calls, cleanup } = await bootWithFetch((url) => {
    if (url.includes("/v1/responses")) return sse("Боковой ответ на /btw");
    if (url.includes("/state")) return Response.json({ id: "sess_p", title: "Main", cwd: "/proj", tags: [] });
    if (url.includes("/messages")) return Response.json({ messages: [{ role: "user", content: "контекст родителя" }] });
    return Response.json({});
  });

  const input = box.querySelector(".okc-input") as HTMLTextAreaElement;
  const send = box.querySelector(".okc-send") as HTMLButtonElement;
  await vi.waitFor(() => expect(input.disabled).toBe(false));
  input.value = "Боковой вопрос";
  send.click();
  await vi.waitFor(() => expect(box.textContent).toContain("Боковой ответ на /btw"));

  const direct = calls.filter((c) => c.url.endsWith("/v1/responses"));
  expect(direct.length).toBe(1);
  expect(direct[0]!.body.model).toBe("kimi/kimi-for-coding");
  expect(direct[0]!.headers["X-Coddy-Session-ID"]).toBeUndefined();
  expect(direct[0]!.body.instructions).toContain("/btw");

  cleanup();
  expect(document.querySelectorAll(".okc-root").length).toBe(0);
});

test("Subchat sends ask profile with metadata.model and pre-creates parent workspace", async () => {
  const { box, calls, cleanup } = await bootWithFetch((url) => {
    if (url.includes("/v1/responses")) return sse("Ответ сабчата");
    if (url.includes("/state")) return Response.json({ id: "sess_p", title: "Main", cwd: "/proj", tags: [] });
    if (url.includes("/messages")) return Response.json({ messages: [{ role: "user", content: "контекст родителя" }] });
    return Response.json({ tags: [] });
  });

  (box.querySelectorAll(".okc-tab")[1] as HTMLButtonElement).click();
  const input = box.querySelector(".okc-input") as HTMLTextAreaElement;
  input.value = "Проверь файл";
  (box.querySelector(".okc-send") as HTMLButtonElement).click();
  await vi.waitFor(() => expect(box.textContent).toContain("Ответ сабчата"));

  const asks = calls.filter((c) => c.url.endsWith("/v1/responses"));
  expect(asks.length).toBe(1);
  expect(asks[0]!.body.model).toBe("ask");
  expect(asks[0]!.body.metadata?.model).toBe("kimi/kimi-for-coding");
  expect(String(asks[0]!.body.input)).toContain("parent-session-context");
  const wsPost = calls.find((c) => c.method === "POST" && c.url.includes("/workspace"));
  expect(wsPost?.body.path).toBe("/proj");
  const patch = calls.find((c) => c.method === "PATCH" && c.url.includes("/coddy/sessions/"));
  expect(patch?.body.mode).toBe("ask");

  cleanup();
});

test("stream error surfaces in the bubble and does not enter /btw model history", async () => {
  const { box, calls, cleanup } = await bootWithFetch((url) => {
    if (url.includes("/v1/responses")) {
      return new Response('{"error":{"message":"provider quota exceeded"}}', { status: 429, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/state")) return Response.json({ id: "sess_p", title: "Main", cwd: "/proj", tags: [] });
    if (url.includes("/messages")) return Response.json({ messages: [] });
    return Response.json({});
  });

  const input = box.querySelector(".okc-input") as HTMLTextAreaElement;
  input.value = "Вызови ошибку";
  (box.querySelector(".okc-send") as HTMLButtonElement).click();
  await vi.waitFor(() => expect(box.textContent).toContain("provider quota exceeded"));
  expect(calls.filter((c) => c.url.endsWith("/v1/responses")).length).toBe(1);
  cleanup();
});
