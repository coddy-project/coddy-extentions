import { afterEach, expect, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { ExtensionRuntime, type ExtensionEntry } from "coddy-runtime";
vi.mock("coddy-remote-env", () => ({
  requireEnvironmentReload: vi.fn(),
  onEnvironmentSwitch: vi.fn(),
}));

const runtimes: ExtensionRuntime[] = [];

function manifest(id: string) {
  return JSON.parse(readFileSync(`${id}/manifest.json`, "utf8")) as Record<
    string,
    unknown
  >;
}

function entry(id: string): ExtensionEntry {
  const source = readFileSync(`${id}/main.js`, "utf8");
  return {
    ...manifest(id),
    sha256: `package-${id}`,
    entry_sha256: createHash("sha256").update(source).digest("hex"),
    enabled: true,
  } as ExtensionEntry;
}

function transport(id: string, writes?: unknown[]) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/providers/upsert")) {
      writes?.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }
    if (url.includes("/coddy/info"))
      return Response.json({ version: "1.4.23" });
    if (url.includes("/coddy/config")) {
      return Response.json({
        providers: [
          {
            name: "neuraldeep",
            type: "neuraldeep",
            api_base: "https://hub.example/v1",
          },
        ],
      });
    }
    if (url.includes("main.js")) {
      return new Response(readFileSync(`${id}/main.js`, "utf8"));
    }
    if (url.includes("style.css")) {
      return new Response(readFileSync(`${id}/style.css`, "utf8"));
    }
    return new Response("");
  });
}

async function activate(
  id: string,
  runtime?: ExtensionRuntime,
  writes?: unknown[],
) {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", transport(id, writes));
  URL.createObjectURL = vi.fn(() => `blob:${id}`);
  URL.revokeObjectURL = vi.fn();
  const owner =
    runtime ??
    new ExtensionRuntime(vi.fn(), async () => import(`../${id}/main.js`));
  await owner.reconcile([entry(id)]);
  expect(owner.snapshot().errors[id], id).toBeUndefined();
  runtimes.push(owner);
  return owner;
}

afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

export { activate, entry, runtimes, transport };
