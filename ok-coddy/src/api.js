import {
  SUBCHAT_TAG,
  SseParser,
  decodeSseFrame,
  extractResponseText,
  formatParentContext,
} from "./core.js";

const PROFILE_IDS = new Set(["agent", "plan", "ask"]);

function bindSignals(coddySignal, callerSignal) {
  const controller = new AbortController();
  const pairs = [];
  for (const sig of [coddySignal, callerSignal]) {
    if (!sig) continue;
    if (sig.aborted) { controller.abort(); break; }
    const onAbort = () => controller.abort();
    sig.addEventListener("abort", onAbort, { once: true });
    pairs.push([sig, onAbort]);
  }
  return {
    signal: controller.signal,
    cleanup() {
      for (const [sig, fn] of pairs) sig.removeEventListener("abort", fn);
      pairs.length = 0;
    },
  };
}

function userItem(text) {
  return { type: "message", role: "user", content: [{ type: "input_text", text: String(text) }] };
}
function assistantItem(text) {
  return { type: "message", role: "assistant", content: [{ type: "output_text", text: String(text) }] };
}

function newSessionId() {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return `sess_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function readError(response) {
  let text = "";
  try { text = await response.text(); } catch { /* нет тела */ }
  try {
    const parsed = JSON.parse(text);
    return String(parsed.error?.message || parsed.message || text || `HTTP ${response.status}`);
  } catch {
    return text ? text.slice(0, 600) : `HTTP ${response.status}`;
  }
}

async function consumeStream(response, { onDelta, onTool }) {
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) throw new Error(await readError(response));

  if (!contentType.includes("text/event-stream")) {
    const body = await response.json();
    if (body.error) throw new Error(String(body.error.message || body.error));
    if (body.status === "incomplete") throw new Error("Ответ модели обрезан лимитом (status=incomplete)");
    const text = extractResponseText(body);
    if (!text.trim()) throw new Error("Модель вернула пустой ответ");
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  let text = "";
  let finalText = "";
  let failed = "";
  let completed = false;
  let incomplete = false;

  const handle = (frames) => {
    for (const frame of frames) {
      if (completed) break;
      const event = decodeSseFrame(frame.event, frame.data);
      if (event.delta) {
        text += event.delta;
        onDelta?.(event.delta, text);
      }
      if (event.text && !text) finalText = event.text;
      if (event.tool) onTool?.(event.tool);
      if (event.error) { failed = event.error; completed = true; break; }
      if (event.incomplete) { incomplete = true; completed = true; break; }
      if (event.done) completed = true;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    handle(parser.push(decoder.decode(value, { stream: true })));
    if (completed) {
      try { await reader.cancel(); } catch { /* поток уже закрыт */ }
      break;
    }
  }
  if (!completed) {
    handle(parser.push(decoder.decode()) || []);
    if (!completed) handle(parser.flush());
  }
  if (failed) throw new Error(failed);
  if (incomplete) throw new Error("Ответ модели обрезан (incomplete) — не считается полным");
  if (!completed) throw new Error("Поток ответа завершился преждевременно (нет маркера окончания)");
  const result = text || finalText;
  if (!result || !result.trim()) throw new Error("Модель вернула пустой ответ");
  return result;
}

export function createApiClient(coddy) {
  const baseSignal = coddy.signal;

  async function listCatalogModels() {
    try {
      const rows = await coddy.models.list();
      return Array.from(rows || [])
        .filter((r) => r && !r.profile && !PROFILE_IDS.has(String(r.id || "")))
        .map((r) => String(r.id))
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  async function currentSessionInfo(sessionId) {
    const raw = sessionId || coddy.sessions.current() || coddy.nav?.currentRoute?.()?.sessionId || null;
    const id = raw === "__none__" ? null : raw;
    if (!id) return { sessionId: null, title: "", cwd: "" };
    try {
      const state = await coddy.sessions.state(id);
      return { sessionId: id, title: state?.title || "", cwd: state?.cwd || "" };
    } catch {
      return { sessionId: id, title: "", cwd: "" };
    }
  }

  async function parentContext(sessionId) {
    const info = await currentSessionInfo(sessionId);
    if (!info.sessionId) return { ...info, summary: "", error: "" };
    try {
      // PageMessages отдаёт хронологически (от старых к новым) хвост истории.
      const rows = await coddy.sessions.messages(info.sessionId, { limit: 40 });
      const chronological = Array.from(rows || []);
      const summary = formatParentContext(info, chronological, 10000);
      return { ...info, summary };
    } catch (err) {
      return { ...info, summary: "", error: String(err?.message || err) };
    }
  }

  async function directComplete({ baseUrl = "", token = "", model, instructions = "", history = [], question, images = [], reasoning = "", signal, onDelta, onTool }) {
    if (PROFILE_IDS.has(String(model || ""))) {
      throw new Error(`/btw требует конкретную модель, а не профиль «${model}»`);
    }
    const { signal: linked, cleanup } = bindSignals(baseSignal, signal);
    try {
      const items = history.map((m) => (m.role === "assistant" ? assistantItem(m.text) : userItem(m.text)));
      items.push(userItem(question));
      const headers = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const body = {
        model,
        input: items,
        stream: true,
        ...(instructions ? { instructions } : {}),
        ...(images.length ? { inline_files: images } : {}),
        ...(reasoning ? { reasoning: { effort: reasoning } } : {}),
      };
      const url = `${baseUrl.replace(/\/+$/, "")}/v1/responses`;
      const response = await fetch(url, {
        method: "POST",
        headers,
        credentials: baseUrl ? "omit" : "same-origin",
        body: JSON.stringify(body),
        signal: linked,
      });
      return await consumeStream(response, { onDelta, onTool });
    } finally {
      cleanup();
    }
  }

  async function prepareSessionWorkspace(sessionId, cwd, signal) {
    const response = await fetch(`/coddy/sessions/${encodeURIComponent(sessionId)}/workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ path: cwd }),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
  }

  async function subchatAsk({ sessionId, model, text, images = [], cwd = "", signal, onDelta, onTool, onSessionId }) {
    const { signal: linked, cleanup } = bindSignals(baseSignal, signal);
    try {
      // Новая сессия создаётся сразу в папке родителя, до того как ask-агент получит инструменты.
      let targetSessionId = sessionId || "";
      if (!targetSessionId && cwd) {
        targetSessionId = newSessionId();
        await prepareSessionWorkspace(targetSessionId, cwd, linked);
        onSessionId?.(targetSessionId);
      }
      const headers = { "Content-Type": "application/json" };
      if (targetSessionId) headers["X-Coddy-Session-ID"] = targetSessionId;
      const response = await fetch("/v1/responses", {
        method: "POST",
        headers,
        credentials: "same-origin",
        body: JSON.stringify({
          model: "ask",
          input: text,
          stream: true,
          ...(model ? { metadata: { model } } : {}),
          ...(images.length ? { inline_files: images } : {}),
        }),
        signal: linked,
      });
      if (!response.ok) throw new Error(await readError(response));
      const responseSid = response.headers.get("X-Coddy-Session-ID");
      if (responseSid && responseSid !== targetSessionId) {
        targetSessionId = responseSid;
        onSessionId?.(targetSessionId);
      }
      const answer = await consumeStream(response, { onDelta, onTool });

      if (targetSessionId) {
        const exists = await coddy.sessions.state(targetSessionId);
        if (!exists) throw new Error("Сервер не подтвердил создание сессии сабчата");
        try {
          const tags = Array.from(new Set([...(exists.tags || []), SUBCHAT_TAG]));
          await fetch(`/coddy/sessions/${encodeURIComponent(targetSessionId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ mode: "ask", tags }),
            signal: baseSignal,
          });
        } catch { /* профиль ask уже задал режим этого хода */ }
      }
      return { sessionId: targetSessionId, text: answer };
    } finally {
      cleanup();
    }
  }

  async function createGithubIssue({ repo, token, title, body }) {
    const cleanRepo = String(repo || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/^\/+|\/+$/g, "");
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleanRepo)) throw new Error("Укажите GitHub репозиторий в формате owner/repo");
    if (!token) throw new Error("Укажите GitHub token в настройках расширения");
    const response = await fetch(`https://api.github.com/repos/${cleanRepo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: String(title).slice(0, 256), body: String(body) }),
      signal: baseSignal,
    });
    const raw = await response.text();
    let data = {};
    try { data = JSON.parse(raw); } catch { data = {}; }
    if (!response.ok) throw new Error(String(data.message || raw.slice(0, 200) || `GitHub HTTP ${response.status}`));
    if (typeof data.html_url !== "string" || !data.html_url.startsWith("https://")) throw new Error("GitHub не вернул ссылку на issue");
    return data.html_url;
  }

  return {
    listCatalogModels,
    currentSessionInfo,
    parentContext,
    directComplete,
    subchatAsk,
    createGithubIssue,
  };
}
