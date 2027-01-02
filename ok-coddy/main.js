// ---- src/core.js ----
const EXT_ID = "ok-coddy";
const SUBCHAT_TAG = "ok-coddy-subchat";
const MAX_BTW_MESSAGES = 40; // 20 обменов, как Claude Code /btw помнит до очистки.
const MAX_TEXT_FILE_CHARS = 180000;




function extractMessageText(msg) {
  if (!msg || typeof msg !== "object") return "";
  if (typeof msg.text === "string" && msg.text) return msg.text;
  const content = msg.content ?? msg.raw?.content ?? msg.text;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") return String(part.text ?? part.content ?? "");
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function extractResponseText(payload) {
  if (!payload || typeof payload !== "object") return "";
  if (typeof payload.output_text === "string" && payload.output_text) return payload.output_text;
  if (Array.isArray(payload.output)) {
    const chunks = [];
    for (const item of payload.output) {
      if (!item || item.type === "reasoning") continue;
      if (typeof item.content === "string") chunks.push(item.content);
      else if (Array.isArray(item.content)) {
        for (const part of item.content) {
          if (typeof part === "string") chunks.push(part);
          else if (part && typeof part.text === "string" && (part.type === "output_text" || part.type === "text" || !part.type)) chunks.push(part.text);
        }
      } else if (item.type === "text" && typeof item.text === "string") chunks.push(item.text);
    }
    if (chunks.length) return chunks.join("");
  }
  if (Array.isArray(payload.choices)) {
    const choice = payload.choices[0];
    const c = choice?.message?.content ?? choice?.delta?.content ?? "";
    if (Array.isArray(c)) return c.map((p) => (typeof p === "string" ? p : String(p?.text ?? p?.content ?? ""))).join("");
    return typeof c === "string" ? c : String(c ?? "");
  }
  return "";
}

function stripParentContextBlock(text) {
  return String(text || "")
    .replace(/<parent-session-context>[\s\S]*?<\/parent-session-context>/g, "")
    .replace(/\n*\(Это справочный контекст основной сессии[^\n]*\)\n*/g, "\n")
    .trim();
}

class SseParser {
  constructor() {
    this.buffer = "";
    this.event = "";
    this.dataLines = [];
  }

  _drain() {
    const frames = [];
    let idx;
    while ((idx = this.buffer.indexOf("\n")) >= 0) {
      let line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line === "") {
        if (this.dataLines.length || this.event) {
          frames.push({ event: this.event, data: this.dataLines.join("\n") });
        }
        this.event = "";
        this.dataLines = [];
      } else if (line.startsWith("event:")) {
        this.event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        this.dataLines.push(line.slice(5).trimStart());
      }
    }
    return frames;
  }

  push(chunk) {
    this.buffer += String(chunk ?? "");
    return this._drain();
  }

  flush() {
    const frames = this.push("\n\n");
    if (this.buffer) this.buffer = "";
    this.event = "";
    this.dataLines = [];
    return frames;
  }
}

function decodeSseFrame(event, data) {
  if (data === "[DONE]" || event === "done") return { done: true };
  if (event === "response.output_text.delta") {
    try {
      const parsed = JSON.parse(data);
      if (typeof parsed.delta === "string") return { delta: parsed.delta };
    } catch {
      return { delta: data };
    }
  }
  if (event === "response.completed" || event === "response.done") {
    try {
      const parsed = JSON.parse(data);
      const resp = parsed.response || parsed;
      if (resp.status === "failed") return { error: String(resp.error?.message || "response failed") };
      return { done: true, text: extractResponseText(resp), incomplete: resp.status === "incomplete" };
    } catch {
      return { error: "Некорректный JSON в кадре response.completed" };
    }
  }
  if (event === "response.failed" || event === "error" || data === "[ERROR]") {
    let message = data || "Ошибка модели";
    try {
      const parsed = JSON.parse(data);
      message = String(parsed.error?.message || parsed.message || parsed.error || message);
    } catch { /* оставляем сырой текст */ }
    return { error: message };
  }
  if (event === "response.output_item.added") {
    try {
      const parsed = JSON.parse(data);
      const item = parsed.item || {};
      if (item.type === "function_call") return { tool: String(item.name || "tool") };
    } catch { /* игнорируем служебный кадр */ }
  }
  if (event === "turn_progress") {
    try {
      const parsed = JSON.parse(data);
      if (parsed.completed) return { done: true };
    } catch { /* игнорируем */ }
  }
  // Профиль agent/plan/ask Coddy шлёт OpenAI chat.completion.chunk без строки event:.
  // Строковый parsed.delta берём только из response.output_text.delta выше, чтобы не смешать reasoning.
  try {
    const parsed = JSON.parse(data);
    const choice = parsed?.choices?.[0];
    const choiceDelta = choice?.delta;
    const content = typeof choiceDelta?.content === "string" ? choiceDelta.content : typeof parsed?.delta?.content === "string" ? parsed.delta.content : "";
    if (choice?.finish_reason && !content) return { done: true };
    if (content) return choice?.finish_reason ? { delta: content, done: true } : { delta: content };
    const tc = choiceDelta?.tool_calls?.[0] || parsed?.delta?.tool_calls?.[0];
    if (tc) return { tool: String(tc.function?.name || tc.title || "tool") };
  } catch { /* не JSON — служебный кадр */ }
  return {};
}

function formatParentContext(meta, rawMessages, maxChars = 9000) {
  // rawMessages — в хронологическом порядке (от старых к новым), как отдаёт PageMessages.
  const messages = Array.isArray(rawMessages) ? rawMessages : [];
  const lines = [];
  for (const msg of messages) {
    const role = String(msg?.role || "");
    if (role !== "user" && role !== "assistant") continue;
    const text = extractMessageText(msg).replace(/\s+/g, " ").trim();
    if (!text) continue;
    lines.push(`${role === "user" ? "Пользователь" : "Coddy"}: ${text.slice(0, 900)}`);
  }
  const recent = lines.slice(-14);
  const title = meta?.title || "без названия";
  const cwd = meta?.cwd || meta?.workspace || "";
  const header = `Сессия Coddy: «${title}»${cwd ? ` (папка ${cwd})` : ""}.\nПоследние сообщения основной сессии:\n`;
  const budget = Math.max(500, maxChars - header.length);
  while (recent.length > 1 && recent.join("\n").length > budget) recent.shift();
  const body = recent.join("\n").slice(-budget);
  return `${header}${body || "(лента пока пуста)"}`;
}

function fileBlock(fileText, fileName) {
  if (String(fileText).length > MAX_TEXT_FILE_CHARS) {
    throw new Error(`Текст файла больше лимита ${MAX_TEXT_FILE_CHARS} символов — обрежьте или приложите фрагмент`);
  }
  return `<file name="${String(fileName || "file").replace(/"/g, "")}">\n${fileText}\n</file>`;
}

function buildBtwInput(question, fileText, fileName) {
  if (!fileText) return question;
  return `${question || "Посмотри приложенный файл и кратко прокомментируй."}\n\n${fileBlock(fileText, fileName)}`;
}

function buildSubchatPrompt(text, parentContext, isFirst, fileText, fileName) {
  const parts = [];
  if (isFirst && parentContext) {
    parts.push(`<parent-session-context>\n${parentContext}\n</parent-session-context>\n(Это справочный контекст основной сессии. Твой ответ остаётся в отдельном сабчате.)`);
  }
  parts.push(text || (fileText ? "Изучи приложенный файл." : ""));
  if (fileText) parts.push(fileBlock(fileText, fileName));
  return parts.join("\n\n");
}

function formatTicketMarkdown({ topic, details, parentTitle, sessionId }) {
  const safeTopic = (topic || "Идея из мини-чата «ОК, кодди»").trim().slice(0, 160);
  const lines = [
    `### Задача`,
    safeTopic,
    "",
    `### Контекст`,
    `Сессия: ${parentTitle || "неизвестна"}${sessionId ? ` (\`${sessionId}\`)` : ""}`,
  ];
  if (details) lines.push("", `### Описание и детали`, details.trim());
  lines.push("", `### Критерии приёмки`, "- [ ] Сценарий из описания реализован и проверен");
  return lines.join("\n");
}

// ---- src/api.js ----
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

function createApiClient(coddy) {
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

// ---- src/duckArt.js ----
const DUCK_SVG = "<svg class=\"okc-rubber-duck\" viewBox=\"0 0 200 180\" aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\">\n            <defs>\n              <radialGradient id=\"okc-rubber-body\" cx=\".35\" cy=\".2\" r=\".84\"><stop stop-color=\"#fff58b\"/><stop offset=\".27\" stop-color=\"#ffdc34\"/><stop offset=\".64\" stop-color=\"#f5b509\"/><stop offset=\"1\" stop-color=\"#cd8206\"/></radialGradient>\n              <radialGradient id=\"okc-rubber-head\" cx=\".3\" cy=\".22\" r=\".86\"><stop stop-color=\"#fff9ac\"/><stop offset=\".32\" stop-color=\"#ffe54b\"/><stop offset=\".72\" stop-color=\"#fac516\"/><stop offset=\"1\" stop-color=\"#dda00c\"/></radialGradient>\n              <radialGradient id=\"okc-rubber-wing\" cx=\".38\" cy=\".15\" r=\".96\"><stop stop-color=\"#ffe448\"/><stop offset=\".6\" stop-color=\"#eeb00c\"/><stop offset=\"1\" stop-color=\"#d78e0c\"/></radialGradient>\n              <linearGradient id=\"okc-rubber-beak\" x1=\"0\" y1=\"0\" x2=\".2\" y2=\"1\"><stop stop-color=\"#ffbe5b\"/><stop offset=\".45\" stop-color=\"#ff8c20\"/><stop offset=\"1\" stop-color=\"#dc5c0c\"/></linearGradient>\n              <linearGradient id=\"okc-rubber-rim\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop stop-color=\"#e6a308\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#9d5d05\" stop-opacity=\".5\"/></linearGradient>\n              <radialGradient id=\"okc-rubber-eye\" cx=\".35\" cy=\".2\" r=\".9\"><stop stop-color=\"#5c5145\"/><stop offset=\".45\" stop-color=\"#29251f\"/><stop offset=\"1\" stop-color=\"#100f0d\"/></radialGradient>\n            </defs>\n            <path d=\"M63 101C43 101 25 91 16 77C8 91 7 114 20 133C36 155 70 164 110 160C145 157 165 140 162 118C159 98 138 89 119 91C98 91 83 98 63 101Z\" fill=\"url(#okc-rubber-body)\"/>\n            <path d=\"M19 124C36 146 75 154 112 148C138 144 155 132 161 120C165 140 146 157 110 160C70 164 36 155 20 133Z\" fill=\"url(#okc-rubber-rim)\"/>\n            <path d=\"M20 88Q24 105 43 111\" fill=\"none\" stroke=\"#fff6ae\" stroke-width=\"4\" stroke-linecap=\"round\" opacity=\".55\"/>\n            <path d=\"M109 97C98 88 87 76 87 59C87 36 102 20 123 20C145 20 161 37 161 57C161 76 151 91 134 98C126 102 117 102 109 97Z\" fill=\"url(#okc-rubber-head)\"/>\n            <ellipse cx=\"110\" cy=\"38\" rx=\"17\" ry=\"8\" fill=\"#fffde0\" opacity=\".48\" transform=\"rotate(-30 110 38)\"/>\n            <ellipse cx=\"106\" cy=\"32\" rx=\"7\" ry=\"3\" fill=\"#fff\" opacity=\".34\" transform=\"rotate(-30 106 32)\"/>\n            <g class=\"okc-rubber-wing\"><path d=\"M47 117C65 103 96 105 113 119C101 138 76 148 55 138C48 134 44 125 47 117Z\" fill=\"url(#okc-rubber-wing)\" stroke=\"#d89409\" stroke-opacity=\".48\" stroke-width=\"1.2\"/><path d=\"M52 119C67 109 88 111 100 116\" fill=\"none\" stroke=\"#fff099\" stroke-width=\"3\" stroke-linecap=\"round\" opacity=\".58\"/><path d=\"M60 133Q81 139 101 126\" fill=\"none\" stroke=\"#c48508\" stroke-width=\"1.3\" stroke-linecap=\"round\" opacity=\".38\"/></g>\n            <path d=\"M149 68C163 65 180 66 188 73C187 81 173 87 155 83L148 80Z\" fill=\"url(#okc-rubber-beak)\"/>\n            <path d=\"M151 78Q170 81 185 75\" fill=\"none\" stroke=\"#b24c0c\" stroke-width=\"1.4\" stroke-linecap=\"round\" opacity=\".7\"/>\n            <path d=\"M159 70Q170 68 179 71\" fill=\"none\" stroke=\"#ffe2a5\" stroke-width=\"2.4\" stroke-linecap=\"round\" opacity=\".7\"/>\n            <g class=\"okc-rubber-tongue\"><path d=\"M169 80C168 87 169 96 175 97C181 97 182 90 179 81Z\" fill=\"#f28a9e\" stroke=\"#bd5267\" stroke-width=\"1\"/><path d=\"m175 85 1 7\" stroke=\"#c35f74\" stroke-width=\"1\" stroke-linecap=\"round\"/></g>\n            <g class=\"okc-rubber-eye\"><ellipse cx=\"143\" cy=\"54\" rx=\"5.4\" ry=\"6.7\" fill=\"url(#okc-rubber-eye)\"/><ellipse cx=\"141.5\" cy=\"51.6\" rx=\"1.6\" ry=\"2\" fill=\"#fff\" opacity=\".95\"/><circle cx=\"145\" cy=\"56.6\" r=\".7\" fill=\"#c7c0a6\" opacity=\".6\"/></g>\n            <path class=\"okc-rubber-sleep-eye\" d=\"M138 55Q143 59 148 54\" fill=\"none\" stroke=\"#62501c\" stroke-width=\"2\" stroke-linecap=\"round\"/>\n            <ellipse cx=\"139\" cy=\"66\" rx=\"5\" ry=\"2.8\" fill=\"#ed9d23\" opacity=\".25\"/>\n            <g class=\"okc-rubber-hat\"><path d=\"m105 25 3-23q17-6 36 1l-2 24\" fill=\"#6d45a0\" stroke=\"#cbb5f5\" stroke-opacity=\".45\"/><path d=\"m108 17 35 1-1 9-37-2Z\" fill=\"#b395e2\"/><ellipse cx=\"124\" cy=\"28\" rx=\"32\" ry=\"6\" fill=\"#9371c3\"/><path d=\"M103 27q20-5 43 0\" stroke=\"#cdb8f0\" stroke-width=\"1.5\" fill=\"none\"/></g>\n            <g class=\"okc-rubber-zzz\" fill=\"#b6a6d5\" font-family=\"system-ui,sans-serif\" font-weight=\"600\"><text x=\"161\" y=\"40\" font-size=\"12\">z</text><text x=\"174\" y=\"25\" font-size=\"17\">Z</text></g>\n          </svg>";

const CANNON_SVG = "<svg class=\"okc-cannon-prop\" viewBox=\"0 0 58 40\" aria-hidden=\"true\"><path d=\"M9 18h30l13-6 3 13-17 1H9Z\" fill=\"#73717e\" stroke=\"#c1bdce\" stroke-width=\"2\"/><circle cx=\"17\" cy=\"30\" r=\"8\" fill=\"#292830\" stroke=\"#c1bdce\" stroke-width=\"3\"/><path d=\"m8 30-5 7h33l-7-10\" fill=\"#52505f\"/></svg>";

// ---- src/tricks.js ----
const TRICK_CATALOG = [
  { id: "flip", label: "Сальто", caption: "Сальто без воды!", duration: 1800 },
  { id: "cannon", label: "Пушка", caption: "Кря-пушка заряжена!", duration: 1600, prop: "cowboy" },
  { id: "tongue", label: "Язык", caption: "Бе-е-е! А сам такой!", duration: 1500 },
  { id: "dance", label: "Диско", caption: "Танцпол слегка скользит", duration: 2300, prop: "disco" },
  { id: "wave", label: "Волна", caption: "Привет с того берега!", duration: 1900 },
  { id: "moonwalk", label: "Лунная", caption: "Лапки вперёд, утка назад", duration: 2500, prop: "glasses" },
  { id: "heart", label: "Сердце", caption: "Лови, пока тёплое!", duration: 1800, prop: "bow" },
  { id: "turbo", label: "Турбо", caption: "Тормоза остались дома", duration: 1700, prop: "glasses" },
  { id: "magic", label: "Магия", caption: "А где же кролик?", duration: 2400, prop: "hat", prop2: "wand" },
  { id: "spin", label: "Спин", caption: "Два оборота до обеда", duration: 1600 },
  { id: "confetti", label: "Праздник", caption: "Кто будет это подметать?", duration: 2000, prop: "party" },
  { id: "sleep", label: "Дрём", caption: "Пять минут… честно", duration: 2800 },
  { id: "sip", label: "Глоток", caption: "Осторожно, горячо!", duration: 2100, prop: "cup" },
  { id: "royal", label: "Монарх", caption: "Пруд временно мой", duration: 2600, prop: "crown" },
  { id: "rodeo", label: "Родео", caption: "Держись за седло!", duration: 2200, prop: "cowboy" },
  { id: "bass", label: "Басы", caption: "Бас щекочет пятки", duration: 2000, prop: "phones" },
  { id: "bow", label: "Поклон", caption: "Спасибо, задний ряд!", duration: 1900, prop: "bow" },
  { id: "detective", label: "Сыщик", caption: "Следы ведут к батону", duration: 2700, prop: "glasses", prop2: "hat" },
  { id: "rocket", label: "Ракета", caption: "До Луны на хлебной тяге", duration: 2200 },
  { id: "jelly", label: "Желе", caption: "Застыть не получается", duration: 1800 },
  { id: "orbit", label: "Орбита", caption: "Облетаю ванну по кругу", duration: 2600 },
  { id: "peek", label: "Прятки", caption: "А хвост видно?", duration: 2400 },
  { id: "robot", label: "Робот", caption: "Кря. Команда принята.", duration: 2000, prop: "glasses" },
  { id: "skate", label: "Коньки", caption: "На льду без шипов", duration: 2700 },
  { id: "bounce", label: "Мяч", caption: "Кто накачал утку?", duration: 2100 },
  { id: "mirror", label: "Зеркало", caption: "Кто тут меня передразнил?", duration: 1800 },
  { id: "dive", label: "Нырок", caption: "Проверю, где тут дно", duration: 2200 },
  { id: "surf", label: "Сёрф", caption: "Волну пустил сосед", duration: 2500, prop: "glasses" },
  { id: "pendulum", label: "Маятник", caption: "Тик, так, кря", duration: 2600 },
  { id: "stretch", label: "Потягушки", caption: "Ещё сантиметр до гуся", duration: 2100 },
  { id: "waltz", label: "Вальс", caption: "Раз, два, кря…", duration: 2700, prop: "bow" },
  { id: "tango", label: "Танго", caption: "Розу съел, танцую так", duration: 2400, prop: "bow" },
  { id: "twist", label: "Твист", caption: "Хвост налево, клюв направо", duration: 2000, prop: "disco" },
  { id: "ballet", label: "Балет", caption: "Лебединое блюдце", duration: 2400, prop: "crown" },
  { id: "break", label: "Брейк", caption: "Кручу на макушке!", duration: 2400, prop: "phones" },
  { id: "shuffle", label: "Шаффл", caption: "Лапки знают дорогу", duration: 2200, prop: "phones" },
  { id: "limbo", label: "Лимбо", caption: "Планку ниже, я резиновая", duration: 2600, prop: "party" },
  { id: "polka", label: "Полька", caption: "Пятка, носок и хвосток", duration: 2100, prop: "bow" },
  { id: "salsa", label: "Сальса", caption: "Добавьте перца!", duration: 2200, prop: "party" },
  { id: "conductor", label: "Дирижёр", caption: "Хор лягушек, вступайте!", duration: 2500, prop: "wand", prop2: "bow" },
  { id: "train", label: "Поезд", caption: "Следующая — Камыши", duration: 2600, prop: "hat" },
  { id: "plane", label: "Самолёт", caption: "Пристегните перья", duration: 2200 },
  { id: "sub", label: "Подлодка", caption: "Клюв на перископную глубину", duration: 2700 },
  { id: "lift", label: "Лифт", caption: "Какой этаж? Кряйний!", duration: 2400 },
  { id: "bike", label: "Велосипед", caption: "Без рук! А где руки?", duration: 2300 },
  { id: "crane", label: "Кран", caption: "Груз в перьях принят", duration: 2500 },
  { id: "sled", label: "Санки", caption: "С горки прямо в чай", duration: 2200, prop: "party" },
  { id: "parachute", label: "Парашют", caption: "Купол из салфетки", duration: 2800 },
  { id: "boomerang", label: "Бумеранг", caption: "Я же обещала вернуться", duration: 2100 },
  { id: "ufo", label: "НЛО", caption: "Заберите меня к уточкам", duration: 2400, prop: "glasses" },
  { id: "sneeze", label: "Чих", caption: "Апчхи! Перо попало", duration: 2000 },
  { id: "hiccup", label: "Икота", caption: "Ик! Кто вспоминал?", duration: 2300, prop: "cup" },
  { id: "laugh", label: "Хохот", caption: "Кря-ха-ха!", duration: 2100 },
  { id: "shy", label: "Стесняшка", caption: "Ой, это всё мне?", duration: 2300, prop: "bow" },
  { id: "nod", label: "Кивок", caption: "Да, да и ещё раз да!", duration: 1600 },
  { id: "no", label: "Отказ", caption: "Нет, суп я не буду", duration: 1700 },
  { id: "shock", label: "Испуг", caption: "Это что, пылесос?!", duration: 1800 },
  { id: "proud", label: "Важность", caption: "Я тут главный по лужам", duration: 2300, prop: "crown", prop2: "bow" },
  { id: "think", label: "Раздумье", caption: "Если хлеб круглый…", duration: 2700, prop: "glasses", prop2: "cup" },
  { id: "faint", label: "Обморок", caption: "Счёт за воду пришёл", duration: 2200 },
  { id: "portal", label: "Портал", caption: "Короткий путь через слив", duration: 2300, prop: "wand" },
  { id: "clone", label: "Ксерокс", caption: "Копия верна. Кряпись", duration: 2200, prop: "glasses" },
  { id: "vanish", label: "Исчезни", caption: "Раз — и нет свидетелей", duration: 2000, prop: "hat" },
  { id: "giant", label: "Великан", caption: "Ванна стала маловата", duration: 2300, prop: "wand" },
  { id: "mini", label: "Кроха", caption: "Помещаюсь в чайной ложке", duration: 2500, prop: "cup" },
  { id: "vortex", label: "Воронка", caption: "Кто вынул пробку?", duration: 2500, prop: "wand" },
  { id: "paper", label: "Бумажка", caption: "Сложите меня в самолётик", duration: 2400 },
  { id: "coin", label: "Монетка", caption: "Орёл или кряк?", duration: 1900, prop: "crown" },
  { id: "hypno", label: "Гипноз", caption: "Вы хотите дать мне хлеб", duration: 2600, prop: "glasses", prop2: "wand" },
  { id: "pixel", label: "Пиксель", caption: "На восьми битах веселей", duration: 2100, prop: "phones" },
  { id: "archer", label: "Лучник", caption: "В яблочко! А можно грушу?", duration: 1900, prop: "cowboy" },
  { id: "boxing", label: "Бокс", caption: "Левой! Другой левой!", duration: 2100 },
  { id: "ski", label: "Слалом", caption: "Флажки целы. Почти", duration: 2500, prop: "glasses" },
  { id: "curl", label: "Кёрлинг", caption: "Трите лёд, я еду!", duration: 2400 },
  { id: "vault", label: "Прыжок", caption: "Через козла и два багета", duration: 2000 },
  { id: "yoga", label: "Йога", caption: "Поза утки клювом вниз", duration: 2800 },
  { id: "push", label: "Отжимания", caption: "Раз, два… уже обед?", duration: 2600 },
  { id: "hoop", label: "Обруч", caption: "Талия где-то здесь", duration: 2200, prop: "disco" },
  { id: "sumo", label: "Сумо", caption: "Мой вес — целых сто грамм", duration: 2300 },
  { id: "medal", label: "Пьедестал", caption: "Кубок за заплыв в тазу", duration: 2400, prop: "crown", prop2: "cup" },
  { id: "wind", label: "Ветер", caption: "Шляпу держу силой мысли", duration: 2200, prop: "hat" },
  { id: "leaf", label: "Листопад", caption: "Жёлтый лист или утка?", duration: 2800 },
  { id: "storm", label: "Шторм", caption: "Девятый вал в стакане", duration: 2300 },
  { id: "freeze", label: "Мороз", caption: "Клюв к кружке примёрз", duration: 1900, prop: "cup" },
  { id: "melt", label: "Оттепель", caption: "Растекаюсь по лужице", duration: 2400 },
  { id: "sun", label: "Рассвет", caption: "Солнце вышло из ванны", duration: 2600, prop: "glasses" },
  { id: "rain", label: "Дождик", caption: "От капель уворачиваюсь", duration: 2100 },
  { id: "sprout", label: "Росток", caption: "Посадили семечко утки", duration: 2400 },
  { id: "quake", label: "Тряска", caption: "Кто включил отжим?", duration: 1700 },
  { id: "bubble", label: "Пузырь", caption: "Не лопни от важности!", duration: 2500 },
  { id: "clock", label: "Часы", caption: "Полкря до полуночи", duration: 2400, prop: "hat" },
  { id: "zip", label: "Молния", caption: "Зиг! Заг! Готово!", duration: 1500 },
  { id: "eight", label: "Восьмёрка", caption: "Два круга, один хвост", duration: 2700 },
  { id: "stairs", label: "Лесенка", caption: "Лифт сломан, иду пешком", duration: 2600 },
  { id: "typing", label: "Набор", caption: "Печатаю одним клювом", duration: 2100, prop: "glasses" },
  { id: "undo", label: "Отмена", caption: "Кто нажал отмену?", duration: 2400 },
  { id: "loading", label: "Загрузка", caption: "Загрузка хлеба: 99 %", duration: 2500, prop: "phones" },
  { id: "bug", label: "Баг", caption: "Это я так задумала", duration: 1800, prop: "glasses" },
  { id: "party", label: "Вечеринка", caption: "Соседи тоже пляшут!", duration: 2600, prop: "party", prop2: "disco" },
  { id: "finale", label: "На бис", caption: "Занавес! Где мой сухарик?", duration: 2800, prop: "crown", prop2: "wand" },
];

// ---- src/propSprites.js ----
const PROP_SPRITES = {
  hat: "data:image/png;base64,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",
  glasses: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAASNUlEQVR42u2ce1Bc13nAv3N22YVddu8uIMQiIZCEhEGSJYGVSeuCkTPTxFE6jrGYzCR2nHGa6XgUJx2P/U+l6aRN9VcVT2dSIechT1O5nka4tpuOsUusR4wr+SX0gsVghBYJL5Jg2Tewr3v6B5zV2at7d+/CSuiP7zfDDLt37+N7nu8799wLgCAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiDIykP4P62traa+vr54th8zxgwHDhwwXrhwsXF6etoYCoWqU6lUbSQSrgcAkGW5mjHWwH8fDkea9F6InEoOAABQSr12SYpSSr2lpbZRSXJMVFauuvqNb3Ref/75Z3xa+7e2tpra2trIwYMHY3dbabl0dfz48bLu7v+q8ng8DcFgYG0kEq6XZbk6FAxaZVmuBgCgBuPWfM4p6gcAgFA6YTAYPBaLxe10lskA5OqWrU1D3cePM0JISu/1E7UfHDr0csWpUyfXjo2NreMGDvj9m2RZrlZeuNVqS/8fjYYzvpfsDlZfv5HY7BKxWkqJ2VIqAwBYSoozzjs7N88AAGamb5BwKMh8Ph/z+wMQDAWIeFw5lRxwOJ1fUEq9kuQ4sXXrttHjx/9zWCnw3s5O4xvd3clCGl3tmIwxw3PPPVc/7B5u+PKGtzYUCrYF/P5NXEdcN5LdwZxOB5SXlxObXSJlFVXMUlJMTCYLczhsWc8bm4sYguGozPXEdQQAoKYnOZUcoJR6CaUTdpt9gAG75nSWX3n0oXbv4WOHfaoZYP/+/ebe3ve/GQz424Oh4G4xcrkhuQDlq1xQarOnDxAJh8A3NQmjo1dYMBQg0Wg4wykku4MBADidDjAVW4jNWgI2u0RMZgsrtdnBIZWBw2EDp7MMJLsFJLuN2Wx2djuLhEgwFCae8Qm4desmmbjuAc/VMdkz7iELEcHckl26WlZe8f6OHQ/2vvLKK8OigPv37zcvJysoo/3QoZcr3nvv3bZr4+OPiLqyWm1QV1vH6tZvoGtr6qCycjXjMikJhmYhHo9BNBoFAIBAIAzx+CzhgaAFdxoAAKXjiMdQC6RoNAw2W6lbskunJIfz9KZNzadff/2In+zZ860dI8PDR7/0erdzQbY0NRkamnakuHHEkwSCMzA+Ngzh6BzcnPSmjV5I1JyusrKScKUCAMTjMbh6dYwMDV5k3PkAAJwO+zs162p7H3vssd+/+OIL00sZIpRGZ4wZ9j6x92tj41e/NzHh/Z6YlapdNWxnczMtq6hiYkBoZbFC68lstkCx2cSUAcavRytIq101rG59zXfIQy27Ph2/dn0nAEBLcwvUbkgP4TlTcj4XmoulHJM7iejlGdvKbK888MC23x079upnS1HwoUMvV7z77rvfuTbueTYQDG9XXqPW8LcS+sjnHDxL166rOU92PfTVhGfcQ+pq61h5eTkJR+cgPj/LAADyNbrWSQulnKU6HqXMvX79xt/s2PFg75EjR0a1iiTGmOGllw7UXbjwyfZr4+PP+AOhPUsxxP2mB63j19XWMVK/8YFEMBQgkt3BVruqSb5pPVcU8O08VakdYz4WJ7HYbE5BlUrJdY08PYdDQXau/1z692uqqy8SQiYAwBOJRoBX5soCrqW5BXw+Hxt0Xyb5GCubHpS60JJd77GW6gx3OAAv2HY2N9PWtkdZ/YZ1jBdfR39zhHknrxO1i1BW/rwQ4pVuqd3JLMUmmJ2PQ3w+c/gVC58TvT26nENM83qUUO2qYT/80XOkrnYteMYnoP/cx+T06ZOMp0E+jAAA8AJu/foNbFWFE05/8H/w5huv52WEXEWzkv5PzzC/P5DTYKIelOfTCpannn6WfGVXCwMA8IxPwJ9O9QIPBG4ro/JEHR1PsrVr1sgTX35JPeMTC0XRV3fS3791nYkHF0+4pWkb+4u2R+n69RtYqd1OS0wGtljpMl7pcuMrql0GADA+NqwpeLHZxIrNJrGrSCtDjzMEQwHyqyP/QlatWi3Xrd9ARRk69n4X2tseJpLdxoxGE/PN+NjUtB8G3W440dujmgnVzlXtqmH19RtJ45btpLJyNbNarcRkMqcrfe78ykp/4PIF0Gt8UQ+S3ZGueUQdiNfa0twCX9nVwq5+cRGmAkkCAND2cAtTZrSMDBCNhqGyoow80Phg+iJ9Ph/zjHuI2omqXTXsyc6nyI7tjartDQBkRH4gOHOHcJFwCD4++yHTowTRKcSoUDqCWkQCACizWLY0LtkdLJmM0VtTt5hWtHHHb2hoZJLdotreqWU77vSjo1eYnnQtyq7UgbL4FWXnjsk/j45eSWfy9BCwqX7TObUKV0tJovF/8rcvklUVTgiGZtOtmZbxtfpcPSlQTQF3TJgsOoLSSKIDZHMC5e+yKddqtcFjezqgfXc7EbJdhuyi8ZWOPzN9g5zv75ezyZNIpUgqmcppE6OBkejsHNNygmy2rF1Xc54uFkN5FxB/9XgHzWb8QCCsafy5ufm0IrIZfz4WJ3qMzwsrpZEKWTErh47Hvv41iM/H2NS0X9P48fgsURp/bm4echl/PhbXZXwAgGSKMLPZsuSi0AiEvA8Ae/R4Dt8u2R2soaExZ8oXDJ8RWSUlxRAJh7IqQq/hlU4g9rlpJSVj1Gg0y/kcUzmryf9vaW6B9raHYWrav/i9/owXCYfA4xlbdrbLlZ31ZoFQOPTvRkIMrxkM0JZKwRN6d9zZ3EwBgPn9md6tJ+XPTN8g3skb7OaklxVK+FxKic7OMcluhmztFje66EhqUbV9559BMDSbYXiNlM+UhleTeamy59s6KrNZURE9PDPje904POz2A0BnVVXVt1MpeCOXE1itNhCnGZWG11IAn4oEALZY1RZ8ajQWmwWz2QK8OhazAFewnlk4LeXW1dYxh8NGRMfPVujNTN8gnqtjst8fgGwy661xuHPmcuRstqOUuQkhf+/1et9eGAIWuXHjxtuNjVt2Tk/7zudyAktJMfH7Z5jS8EoFiJ6/KCRvZxgvdAAA9I53+UTBcmfO1PYpLy8neoa6SDgEI58PML8/wJRV+3KMn4/MasZ3SLaLERr5+uTI5PTtGkBgaGjwcmNjU8f09MybuQ6YSwHc8Ivjb8GMnksRWt/zjEApc1NCfwsETiYSicmFdFjkYozVB/z+n9nszpz36bWifm5uHq6Mfp411eeT7pdjbKUDS3YHY4nkvsnx28a/wwEAAGQZ+ihlbqvV1qTsp8XPfGIDYOE+taWkmMzOzbOByxfSEV9sNoHRaJbzbW0KoQje1kWj4bSyKWXuzZs3P6SymMMHAAOtra09IyMjn2VbyKJy65bl09fnG/GFqoUolXtGxkc/Um6j4ofW1lbT8LDbL9mlU8ofij3y7Nw840rgipi47oETvT1s3OO5I+XNx+IkH+PHYrMZf0tBnOJN1y5l5Qf6+vriDQ1NTrV9+vr64mVl5Qe0CqdwdE61pe3/9AwbGBzKavREKkXulfGVRazVUkIMRuNRbmNNB+CRYTAW/VZ5UFGZkXAoY9vA5Qtw9uxHPOqZGPFcaD3GX47Blax2VWfMMVDK3F1dh3sAABYLX1V+/ON979lspW4157856WXKIu9M30k2eePWHXJz2fXIv1xn15ol5M5rNJplWYY+0caqDsCpqVkzKtkdTKyYeQEUjYZh5PMBxlee8KjnxR0XWM9kRiEiXfsmUBXhbd2CEaVTu3fvzrlMbN++fXExA0aj4bTzB0MBwp1/aMhNRKcXDZ5Kpu65w4sGF4N1wfnlHi2nV3WA3t7eOUrlHq1U6Bn3kBO9PUxUgOjtuVLd3RBcWewpp4OdZWXHABbW9mnty7cZjMYTSufnNdDHZz9kJ3p72NDgBbaUmbu75fBqQ3X688Jk3x3pX9UB0j9a3Enr4GJ06R3b7qbgyn6dL5zk6f/733/6EgBAtsWifNvu3e0nxe/D0bm07MFQgARDAaIcZ3Nlt3sl+2pX9R22MBiMp9XSv6oDpOuAxZ3SZbLPl3FnScuoKyW4sl8/139O6AakU/v27Yvr3b+rqyvidNjf4Z9vTnqzyr7S8orYrCXpW8xWqw0ISV2qqVkzqvV7qrVhy9amIYdkuyim/ZVK68tJ/wCQTv+d0GnIdQxhGDjKj+WdvE5sdonAfQyX12aXMmofQsiHvb29c2rpX9MBWltbTW90dycJIR+qzYzdjRWuhRwDxX7cIdkufvTR2fMAAN3QnXOg5sNAR8cT/0spS3cD4VCQVbtq2ErJzqe3ledXztWYzBYm3rQzGI0nsh1X1QFWV1XJvBgSx32fz8f0zKWvZAQ4nQ4QFz0QSv+NEJLSigCtADh48GBMskunuLzn+s+Bchi4F8bWMrra95LdweKx2Yx7HlrtX1YH4FFQtHbNCWX1r6wy7yesVlvGUCXZHezB7Q8eyaYArQkhcejgSg9H5wqSAZXZNJux8zleff1G4rk6Jutp/3LWAHs7O42X/vjHKKVy1/0+DKhd1+L0Z9cb3d3JfKJf5OOPP/rM6bC/wwNg3OOBalcNW25kK/8vWAFolwgPgFztX04HSLcQimFALDDuJ8OrrelbXbX6pXyjX60YTM/8zdzMmYazpfK7nf3CoSATC2FCDK/lkj+nMRsampyppHxLa4Ws2srcfCv2QmSULU3b0qtdrVYbOB32wyNfjPx0uQ+KMsYMmzdt/kTvusmVYkvTNub3B8A7eZ0syv/OyBcjj+faj+YqhoaH3X5K5S4xC6i1WmpjWbY/vVGUy+tF4W/3/bejfznG39vZaSSEpIxFRf+gJv/9hKnYQnjxu1j9H82V/nM6gPLmkHJx5Eoqg2cfq9UGzbv+PEN4amAv9PX1xbNN++qBO8/QkPsPlMo9hVxoWmhd8Luweqt/3TXAggIGLxOSuiRGe0tzi2oqv9d07P0u9H96hokzX52de3+93Oi/sxYqOiDeIFvpLKA8P69PrJYSQqncNTzs9uspfqmeNAgAwNOgeOI9ex4n4gXxv7stOI/+ttZ2sJQUk0H3ZcJTv7HI9IO78ZaQoaHBy9TAXuBDAX/E+l4PC0odt7W2p+9T8Fu/PGPrKX5pPmlQzAIf9J2Gjo4nVWfHCu0ISufiyn9k91/Ca8deZWLqHxoavLzc1K/FyMjwLwlJXeLXMR+Lk7bWdrjbTqAWXNFoGLY0bWPP/ODZjIddKJW78tFBXi1dY+OWbYl4ql98ycAPf/Qc+fk//p0uBSzliWOt7uGpp58l//Pfb8reyeuk2lXDKJW7Rr4Y+amedx0tB2VX1NbaDrUbGuDY7351x7Uvt7jNpoNqVw37+T8dJC//4p+ZmAENRlqZa/JnyQ4AALB5c8Pzcoq8rPbgBL94/vhzIecMlM+8iU5Iqdyjp+UpFC6Xa6vVIp3n17Bnz+Nkw8Ym9urRf9VVE2Wbv1BiNlvAYDTArNA5qbV9kt3Bikz0yaEh9x/yqm3yFd7n831SUVFWYTaV7JIZI9FoGBKJeEYLFp0Nk5mZKWIymZdt9EQiDiaTGWw2J1BKIZGIQzgSIolEHITIf+ZeFmCRSOSWubjoLVup429kxsjg4CWIhoPM4XDA1NQtwq9Zs2UzmdN/3MhGYxGUWq2s2FwMxeZiiMXmF5aSpRIQCPjAZDKDZHcwmTGSSMRhauoWCUdCaeNTA3thePjzY3s7O41ut1u+axlALROIqZm/Zkb5eplkMkajs3O6plGVb9UKh4JM+WQrF3pkZPiXK1WJu1yurbZS20FZpt9Ue+hUfOA0n2wovlhLfMdA/6dnMia7+O9uR/4jRoA/5dX5kEIoIB5PfAsAgD+lyh89Vr4ggS8dT7cuwivP+Fw2f+qIb1MaHgCg1FLyWrHF8ouhocHL90Mf7qpy/aS0tPSZRCK5gzu58t0Byhc36co0whNVSh2YzRawlBgPE2r8WT5jfkEdQHQEYPCozOS/lmXSpGess1pKiFZGUNuvpKT4g0Q89jYQODk5OTlwP07HVlVVfZtSujuVSu1W6kHt1XlKxCyhpTuDAd4iQPoSycR/TE9P+5Z7zQW/sVNRUVFuNBpbCZB1hJKNyreHiorJ6EeFxReEkGFKqZfJ7AoDdi2ZTPYVQth7PTwwxurV9MB1oGVkrgtRD/ez4yMIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiAIgiDL4v8BA99MNcY6CbsAAAAASUVORK5CYII=",
  phones: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjkyIDEyIDU0IDc2Ij4KPGRlZnM+CiAgPGxpbmVhckdyYWRpZW50IGlkPSJnYiIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjAiPgogICAgPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjMGI1NmMyIi8+PHN0b3Agb2Zmc2V0PSIuNDUiIHN0b3AtY29sb3I9IiMyNDkwZmYiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMwZDVmZDYiLz4KICA8L2xpbmVhckdyYWRpZW50PgogIDxyYWRpYWxHcmFkaWVudCBpZD0iZ2MiIGN4PSIuMzUiIGN5PSIuMjgiIHI9Ii44NSI+CiAgICA8c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiM2M2I4ZmYiLz48c3RvcCBvZmZzZXQ9Ii40NSIgc3RvcC1jb2xvcj0iIzFiN2VmZiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzA4NDliOCIvPgogIDwvcmFkaWFsR3JhZGllbnQ+CiAgPHJhZGlhbEdyYWRpZW50IGlkPSJnY2luIiBjeD0iLjQiIGN5PSIuMzUiIHI9Ii44Ij4KICAgIDxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iIzE1NjNkNCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzBhNGViOCIvPgogIDwvcmFkaWFsR3JhZGllbnQ+CjwvZGVmcz4KPHJlY3QgeD0iMTEzIiB5PSIxNCIgd2lkdGg9IjE1IiBoZWlnaHQ9IjQ0IiByeD0iNC41IiBmaWxsPSJ1cmwoI2diKSIgc3Ryb2tlPSIjMDYzZDk5IiBzdHJva2Utd2lkdGg9IjEiLz4KPHJlY3QgeD0iMTE2LjUiIHk9IjE2IiB3aWR0aD0iMy4yIiBoZWlnaHQ9IjM4IiByeD0iMS42IiBmaWxsPSIjOWVkN2ZmIiBvcGFjaXR5PSIuNTUiLz4KPGNpcmNsZSBjeD0iMTE5IiBjeT0iNjgiIHI9IjE0LjUiIGZpbGw9InVybCgjZ2MpIiBzdHJva2U9IiMwNjNkOTkiIHN0cm9rZS13aWR0aD0iMS4zIi8+CjxjaXJjbGUgY3g9IjExOSIgY3k9IjY4IiByPSI5LjUiIGZpbGw9InVybCgjZ2NpbikiIHN0cm9rZT0iIzZjYzBmZiIgc3Ryb2tlLW9wYWNpdHk9Ii42NSIgc3Ryb2tlLXdpZHRoPSIxLjEiLz4KPGVsbGlwc2UgY3g9IjExMyIgY3k9IjYxIiByeD0iNC41IiByeT0iMi42IiBmaWxsPSIjZTNmM2ZmIiBvcGFjaXR5PSIuNjUiIHRyYW5zZm9ybT0icm90YXRlKC0zMCAxMTMgNjEpIi8+Cjwvc3ZnPg==",
  crown: "data:image/png;base64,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",
  bow: "data:image/png;base64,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",
  cowboy: "data:image/png;base64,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",
  party: "data:image/png;base64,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",
  disco: "data:image/png;base64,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",
  wand: "data:image/png;base64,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",
  cup: "data:image/png;base64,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",
};

// ---- src/duck.js ----
const TRICKS = TRICK_CATALOG.map(({ id }) => id);
const TRICK_LABELS = Object.fromEntries(TRICK_CATALOG.map(({ id, caption }) => [id, caption]));

function mountDuckStage(container, controlsEl, opts = {}) {
  const doc = container.ownerDocument;
  const win = doc.defaultView || window;
  let isOpen = true;
  let autoEnabled = opts.autoplay !== false && !win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let autoTimer = null;
  let trickTimer = null;
  let nextIndex = 0;
  let lastTrick = "";
  let disposed = false;

  const stage = doc.createElement("div");
  stage.className = "okc-pet-stage";
  stage.innerHTML = `${CANNON_SVG}<div class="okc-stage-orb"></div><div class="okc-toast"></div><div class="okc-duck-wrap ok-duck" role="button" tabindex="0" title="Кликните — следующий трюк" aria-label="Резиновая уточка: следующий трюк"></div>`;
  container.append(stage);

  const toast = stage.querySelector(".okc-toast");
  const duck = stage.querySelector(".okc-duck-wrap");

  const body = doc.createElement("div");
  body.className = "okc-duck";
  body.innerHTML = DUCK_SVG;
  duck.append(body);

  const details = doc.createElement("details");
  details.className = "okc-pet-controls";
  const summary = doc.createElement("summary");
  const statusSpan = doc.createElement("span");
  statusSpan.className = "okc-pet-status";
  const chevron = doc.createElement("span");
  chevron.textContent = "Трюки ⌄";
  summary.append(statusSpan, chevron);
  const playback = doc.createElement("div");
  playback.className = "okc-pet-playback";
  const autoBtn = doc.createElement("button");
  autoBtn.type = "button";
  const randomBtn = doc.createElement("button");
  randomBtn.type = "button";
  randomBtn.textContent = "Случайный трюк ✦";
  playback.append(autoBtn, randomBtn);
  const grid = doc.createElement("div");
  grid.className = "okc-trick-grid";
  const filter = doc.createElement("input");
  filter.type = "search";
  filter.placeholder = "Найти трюк";
  filter.setAttribute("aria-label", filter.placeholder);
  filter.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") event.stopPropagation();
    if (event.key === "Enter") event.preventDefault();
  }, { signal: opts.signal });
  filter.addEventListener("input", () => {
    const query = filter.value.trim().toLowerCase();
    for (const button of grid.children) button.hidden = !button.textContent.toLowerCase().includes(query);
    grid.scrollTop = 0;
  }, { signal: opts.signal });
  playback.append(filter);
  for (const { id, label } of TRICK_CATALOG) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "okc-trick";
    btn.textContent = label;
    btn.dataset.trick = id;
    btn.addEventListener("click", () => performTrick(id), { signal: opts.signal });
    grid.append(btn);
  }
  details.append(summary, playback, grid);
  controlsEl.append(details);

  function clearEffects() {
    win.clearTimeout(trickTimer);
    delete duck.dataset.trick;
    toast.classList.remove("show");
    stage.querySelectorAll(".okc-shot, .okc-confetti, .okc-prop").forEach((n) => n.remove());
  }

  function canAutoplay() {
    return autoEnabled && isOpen && !doc.hidden && !disposed;
  }

  function updateStatus() {
    statusSpan.textContent = `${autoEnabled ? "Трюки по кругу" : "Пауза"} · ${TRICKS.indexOf(lastTrick) + 1} / ${TRICKS.length}`;
    autoBtn.textContent = autoEnabled ? "Пауза" : "Продолжить";
    autoBtn.setAttribute("aria-pressed", String(autoEnabled));
  }

  function schedule(delay) {
    win.clearTimeout(autoTimer);
    updateStatus();
    if (canAutoplay()) autoTimer = win.setTimeout(playNext, delay);
  }

  function performTrick(trick) {
    const index = TRICKS.indexOf(trick);
    if (disposed || !isOpen || doc.hidden || index < 0) return;
    const { caption, duration, prop, prop2 } = TRICK_CATALOG[index];
    clearEffects();
    // Restart CSS even when the same trick is selected twice.
    void duck.offsetWidth;
    duck.style.setProperty("--okc-duration", `${duration}ms`);
    duck.dataset.trick = trick;
    lastTrick = trick;
    nextIndex = (index + 1) % TRICKS.length;
    toast.textContent = caption;
    toast.classList.add("show");
    for (const key of [prop, prop2]) {
      if (!key) continue;
      const image = doc.createElement("img");
      image.className = `okc-prop okc-prop-${key}`;
      image.src = PROP_SPRITES[key];
      image.alt = "";
      body.append(image);
    }
    if (trick === "cannon") {
      const shot = doc.createElement("span");
      shot.className = "okc-shot";
      stage.append(shot);
    } else if (trick === "confetti") {
      const colors = ["#ffcf45", "#a88cff", "#58e1be", "#ff7baa", "#8ecbff"];
      for (let i = 0; i < 22; i++) {
        const bit = doc.createElement("i");
        bit.className = "okc-confetti";
        bit.style.background = colors[i % colors.length];
        bit.style.setProperty("--x", `${(Math.random() - 0.5) * 280}px`);
        bit.style.setProperty("--y", `${-25 - Math.random() * 110}px`);
        stage.append(bit);
      }
    }
    trickTimer = win.setTimeout(clearEffects, duration);
    schedule(duration + 1200);
  }

  function playNext() {
    performTrick(TRICKS[nextIndex]);
  }

  function setOpen(open) {
    if (disposed) return;
    isOpen = Boolean(open);
    if (!isOpen) clearEffects();
    schedule(900);
  }

  autoBtn.addEventListener("click", () => {
    autoEnabled = !autoEnabled;
    if (!autoEnabled) {
      win.clearTimeout(autoTimer);
      updateStatus();
    } else schedule(500);
  }, { signal: opts.signal });
  randomBtn.addEventListener("click", () => {
    const pool = TRICKS.filter((t) => t !== lastTrick);
    performTrick(pool[Math.floor(Math.random() * pool.length)]);
  }, { signal: opts.signal });
  duck.addEventListener("click", playNext, { signal: opts.signal });
  duck.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      playNext();
    }
  }, { signal: opts.signal });
  function onVisibilityChange() {
    if (doc.hidden) clearEffects();
    schedule(900);
  }
  doc.addEventListener("visibilitychange", onVisibilityChange, { signal: opts.signal });

  schedule(1200);

  return {
    performTrick,
    setOpen,
    destroy() {
      disposed = true;
      win.clearTimeout(autoTimer);
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      clearEffects();
      stage.remove();
      details.remove();
    },
  };
}

// ---- src/formatDom.js ----
function el(doc, tag, className = "", text = "") {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function button(doc, className, text, onClick, title = "") {
  const b = el(doc, "button", className, text);
  b.type = "button";
  if (title) b.title = title;
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

function appendInline(parent, text, doc) {
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parent.append(doc.createTextNode(text.slice(last, m.index)));
    const token = m[0];
    if (token.startsWith("`")) parent.append(el(doc, "code", "", token.slice(1, -1)));
    else parent.append(el(doc, "strong", "", token.slice(2, -2)));
    last = m.index + token.length;
  }
  if (last < text.length) parent.append(doc.createTextNode(text.slice(last)));
}

/** Безопасный Markdown-lite: только текстовые узлы и ограниченные теги, без innerHTML. */
function appendRichText(container, markdown, doc = container.ownerDocument) {
  const src = String(markdown ?? "");
  const blocks = src.split(/```([\w+-]*)\n?([\s\S]*?)```/g);
  for (let i = 0; i < blocks.length; i += 3) {
    const prose = blocks[i];
    if (prose && prose.trim()) {
      for (const para of prose.split(/\n{2,}/)) {
        if (!para.trim()) continue;
        const p = el(doc, "p");
        appendInline(p, para.replace(/^\s*[-•]\s+/gm, "• "), doc);
        container.append(p);
      }
    }
    const code = blocks[i + 2];
    if (code !== undefined && code !== "") {
      const pre = el(doc, "pre");
      const c = el(doc, "code", "", code.replace(/\n$/, ""));
      pre.append(c);
      container.append(pre);
    }
  }
}

async function copyToClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    await globalThis.navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

// ---- src/ticketDiag.js ----
const TICKET_SYSTEM_PROMPT = [
  "Ты помогаешь пользователю Coddy оформить качественный тикет (задачу/issue) на основе его вопроса, ответов и приложенных материалов.",
  "Отвечай ТОЛЬКО готовым Markdown-текстом тикета на русском языке, без обёртки ``` и без вводных фраз.",
  "Строго сохраняй структуру из ровно таких разделов:",
  "### Задача — одна чёткая фраза, сформулированная как действие или проблема.",
  "### Контекст — сессия, проект и краткая предыстория (2–4 строки).",
  "### Диагностика — маркированный список собранных фактов окружения и сессии (версия Coddy, модель, режим, cwd, состояние), наблюдаемое поведение против ожидаемого и предполагаемые причины. Чётко отделяй проверенные факты от гипотез; никогда не выдумывай ошибки, коды, строки логов или симптомы, которых нет во входных данных.",
  "### Обзор документации — краткий анализ релевантности переданных выдержек документации к тикету: укажи конкретные имена файлов и разделы, что в них сказано по теме, и где документация молчит или противоречит наблюдению. Если выдержки не по теме или пусты — честно напиши об этом, не выдумывай цитаты.",
  "### Шаги и детали — пронумерованные шаги воспроизведения или контекст обсуждения, если они следуют из диалога; иначе краткое описание задачи.",
  "### Предлагаемое решение — конкретный, выполнимый план из 2–5 пунктов с учётом документации.",
  "### Приложения — перечисли приложенные скриншоты и файлы по их точным именам и по одной строке о том, что на них должно быть видно (или что видно на изображении, если оно передано). Если скриншотов нет — укажи, какие скриншоты стоит добавить при наличии.",
  "### Критерии приёмки — 3–6 проверяемых пунктов в формате `- [ ] ...`.",
].join("\n");

function parseLocalDocLinks(markdown, limit = 16) {
  const out = [];
  const seen = new Set();
  const re = /\[([^\]]*)\]\(([^)]+\.md)(?:#[^)]*)?\)/g;
  for (const m of String(markdown || "").matchAll(re)) {
    const href = m[2].trim();
    if (/^(https?:|mailto:|#)/i.test(href) || href.includes("..") || href.startsWith("/")) continue;
    const clean = href.replace(/^\.\//, "").replace(/%20/g, " ");
    if (!seen.has(clean)) { seen.add(clean); out.push({ path: clean, title: m[1] }); }
    if (out.length >= limit) break;
  }
  return out;
}

function rankDocCandidates(candidates, question, maxCount = 4) {
  const stems = Array.from(new Set(String(question || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 4).map((t) => t.slice(0, 5))));
  const score = (c) => {
    const hay = `${c.path} ${c.title || ""}`.toLowerCase();
    return (c.priority || 0) + stems.reduce((acc, s) => acc + (hay.includes(s) ? 25 : 0), 0);
  };
  return candidates
    .slice()
    .sort((a, b) => score(b) - score(a))
    .slice(0, maxCount);
}

function buildTicketUserPrompt({ question, exchanges = [], diagnosticsText, docsText, filesInfo = [], sessionInfo }) {
  const history = exchanges
    .filter((m) => (m.role === "user" || m.role === "assistant") && !m.kind && !m.error && m.text && m.text !== "…")
    .slice(-8)
    .map((m) => `${m.role === "user" ? "Пользователь" : "Coddy"}: ${m.text.slice(0, 2500)}`)
    .join("\n\n");
  return [
    `Тема тикета от пользователя: ${question || "(уточни из контекста)"}`,
    sessionInfo ? `Название основной сессии: ${sessionInfo.title || "—"}` : "",
    "",
    "## Собранная диагностика окружения и сессии (проверенные данные хоста)",
    diagnosticsText || "(диагностика недоступна)",
    "",
    "## Выдержки документации проекта/сессии (прочитаны автоматически)",
    docsText || "(документация в текущей рабочей папке не найдена)",
    "",
    "## Приложенные файлы и скриншоты",
    filesInfo.length
      ? filesInfo.map((f) => `- ${f.name} (${f.kind}, ${f.sizeKb} КБ)${f.note ? ` — ${f.note}` : ""}`).join("\n")
      : "(пользователь не приложил скриншоты или файлы)",
    "",
    "## Последние сообщения мини-чата (контекст диалога)",
    history || "(пока пусто)",
  ].filter((v) => v !== "").join("\n");
}

function formatDiagnosticsBlock(data) {
  const lines = Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `- **${k}**: ${String(v)}`);
  return lines.join("\n");
}

async function safeFetchJson(fetchFn, url, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(url, { credentials: "same-origin", signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function collectDiagnostics(coddy, originKey, localMode) {
  const fetchFn = globalThis.fetch.bind(globalThis);
  const [hostInfo, statusJson, wsJson] = await Promise.all([
    coddy.host?.info?.().catch?.(() => null) ?? Promise.resolve(null),
    safeFetchJson(fetchFn, "/coddy/status"),
    safeFetchJson(fetchFn, `/coddy/workspace/context${originKey && originKey !== "__none__" ? `?session_id=${encodeURIComponent(originKey)}` : ""}`),
  ]);
  let extVersion = "—";
  try {
    const m = JSON.parse(await coddy.assets.text("manifest.json"));
    if (m.version) extVersion = m.version;
  } catch { /* fallback */ }
  let title = "—", cwd = "—", sid = originKey || "—";
  try {
    const info = await coddy.sessions?.state?.(originKey);
    if (info) { title = info.title || "—"; cwd = info.cwd || "—"; }
  } catch { /* сессия могла отсутствовать */ }
  const chatStatus = coddy.chat?.status?.() || null;
  const nav = globalThis.navigator || {};
  return formatDiagnosticsBlock({
    "Версия Coddy": hostInfo?.coddy_version || statusJson?.build?.version || "—",
    "Версия SDK расширений": hostInfo?.sdk_version ?? "—",
    "Версия расширения «ОК, кодди»": extVersion,
    "Сессия": sid,
    "Название сессии": title,
    "Рабочая папка сессии": cwd,
    "Рабочее пространство по умолчанию": wsJson?.path || "—",
    "Git в рабочей папке": wsJson ? (wsJson.is_git_repo ? "да" : "нет") : "—",
    "Модель основного поля ввода": coddy.composer?.getModel?.() || "—",
    "Режим основного поля ввода": coddy.composer?.getMode?.() || "—",
    "Режим мини-чата, откуда создан тикет": localMode === "subchat" ? "Subchat · ask" : "/btw",
    "Ход основного агента сейчас": chatStatus ? (chatStatus.running ? "выполняется" : "не выполняется") : "—",
    "Платформа браузера": `${nav.platform || "—"}, ${nav.language || "—"}`,
    "Экран / окно": `${globalThis.screen?.width || 0}×${globalThis.screen?.height || 0}, окно ${globalThis.innerWidth || 0}×${globalThis.innerHeight || 0}`,
    "Соединение браузера": nav.onLine === false ? "offline" : "online",
    "User-Agent": nav.userAgent || "—",
    "Время сбора": new Date().toISOString(),
  });
}

async function collectDocsExcerpts(cwd, question) {
  if (!cwd || cwd === "—") return { text: "", files: [] };
  const fetchFn = globalThis.fetch.bind(globalThis);
  const baseCandidates = [
    { path: "README.md", title: "README", priority: 30 },
    { path: "AGENTS.md", title: "AGENTS", priority: 10 },
    { path: "README.ru.md", title: "README ru", priority: 15 },
  ];
  const readDoc = async (path) => {
    const res = await safeFetchJson(fetchFn, `/coddy/workspace/file?path_rel=${encodeURIComponent(path)}&cwd=${encodeURIComponent(cwd)}`, 3500);
    if (!res || !Array.isArray(res.lines)) return null;
    return { path, text: res.lines.join("\n") };
  };

  const readme = await readDoc("README.md");
  const pool = [...baseCandidates];
  if (readme) pool.push(...parseLocalDocLinks(readme.text).map((c) => ({ ...c, priority: 5 })));
  const picked = rankDocCandidates(pool, question, 4);
  const chunks = [];
  const files = [];
  const fetched = new Set();
  // README читаем первым, если он выбран
  picked.sort((a, b) => (a.path === "README.md" ? -1 : b.path === "README.md" ? 1 : 0));
  for (const c of picked) {
    if (fetched.has(c.path)) continue;
    fetched.add(c.path);
    const doc = c.path === "README.md" && readme ? readme : await readDoc(c.path);
    if (doc) {
      chunks.push(`--- ${doc.path} ---\n${doc.text.slice(0, 4200)}`);
      files.push(doc.path);
    }
  }
  return { text: chunks.join("\n\n").slice(0, 14000), files };
}

function screenshotFileName(prefix = "screenshot") {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `${prefix}-${stamp}.png`;
}

function dataUrlToFile(dataUrl, name = "screenshot.png") {
  const comma = dataUrl.indexOf(",");
  const mime = (dataUrl.slice(0, comma).match(/data:([^;]+)/) || [, "image/png"])[1];
  const bytes = Uint8Array.from(atob(dataUrl.slice(comma + 1)), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: mime });
}

function isDisplayCaptureSupported(navigatorObj = globalThis.navigator) {
  return Boolean(navigatorObj?.mediaDevices && typeof navigatorObj.mediaDevices.getDisplayMedia === "function");
}

async function readClipboardImageToFile(navigatorObj = globalThis.navigator) {
  if (typeof navigatorObj?.clipboard?.read !== "function") return null;
  try {
    const items = await navigatorObj.clipboard.read();
    for (const item of items || []) {
      const mime = (item.types || []).find((t) => t.startsWith("image/"));
      if (!mime) continue;
      const blob = await item.getType(mime);
      const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
      return new File([blob], `clipboard-${Date.now()}.${ext}`, { type: mime });
    }
    return null;
  } catch {
    return null;
  }
}

async function captureScreenshotToFile(opts = {}) {
  const win = opts.win || globalThis.window;
  const doc = opts.doc || globalThis.document;
  const nav = opts.navigatorObj || globalThis.navigator;
  if (!nav?.mediaDevices?.getDisplayMedia) throw new Error("Захват экрана не поддерживается в этом окружении");
  const stream = await nav.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
  try {
    const video = doc.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => setTimeout(r, 150));
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.min(1, 1600 / Math.max(vw, vh));
    const canvas = doc.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Не удалось создать canvas для снимка");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrlToFile(dataUrl, screenshotFileName());
  } finally {
    for (const track of stream.getTracks?.() || []) track.stop();
  }
}

function detectPlatformKind(navigatorObj = globalThis.navigator) {
  const kindFrom = (raw) => {
    const s = String(raw || "").toLowerCase();
    if (!s.trim()) return "";
    if (/android|iphone|ipad|ipod/.test(s)) return "other";
    if (/win/.test(s)) return "windows";
    if (/mac/.test(s)) return "mac";
    if (/linux|cros|x11/.test(s)) return "linux";
    return "";
  };
  for (const src of [navigatorObj?.userAgentData?.platform, navigatorObj?.platform, navigatorObj?.userAgent]) {
    const kind = kindFrom(src);
    if (kind) return kind;
  }
  return "other";
}

function getPlatformHints(navigatorObj = globalThis.navigator) {
  const kind = detectPlatformKind(navigatorObj);
  if (kind === "mac") {
    return {
      kind, osName: "macOS", pasteShortcut: "Cmd+V",
      intro: "В десктопном окне Coddy браузерный захват экрана недоступен — снимите экран сразу в буфер macOS и вставьте:",
      shortcuts: [
        { keys: "Ctrl+Shift+Cmd+4", label: " — выделить область экрана в буфер" },
        { keys: "Ctrl+Shift+Cmd+3", label: " — весь экран в буфер" },
      ],
    };
  }
  if (kind === "windows") {
    return {
      kind, osName: "Windows", pasteShortcut: "Ctrl+V",
      intro: "В десктопном окне Coddy браузерный захват экрана недоступен — снимите экран в буфер Windows и вставьте:",
      shortcuts: [
        { keys: "Win+Shift+S", label: " — выделить область экрана («Фрагмент и набросок») в буфер" },
        { keys: "Alt+PrtScn", label: " — снимок активного окна в буфер (PrintScreen тоже может копировать в буфер)" },
      ],
    };
  }
  if (kind === "linux") {
    return {
      kind, osName: "Linux", pasteShortcut: "Ctrl+V",
      intro: "В десктопном окне Coddy браузерный захват экрана недоступен — скопируйте снимок в буфер обмена и вставьте:",
      shortcuts: [
        { keys: "Shift+PrintScreen", label: " — область экрана в буфер (в GNOME/KDE/Xfce)" },
        { keys: "PrintScreen", label: " — снимок экрана/окна; если среда сохраняет в файл, выберите его кнопкой ниже" },
      ],
    };
  }
  return {
    kind, osName: "системы", pasteShortcut: "Ctrl+V",
    intro: "Браузерный захват экрана недоступен — скопируйте снимок экрана в буфер обмена и вставьте:",
    shortcuts: [],
  };
}

// ---- src/ui.js ----
const PROFILES = new Set(["agent", "plan", "ask"]);

function modeOfTheme(theme) {
  const raw = typeof theme === "string" ? theme : theme?.mode;
  return raw === "light" ? "light" : "dark";
}

function nonProfile(id) {
  return Boolean(id) && !PROFILES.has(String(id));
}

function shortTitle(text) {
  const clean = String(text || "вопрос").replace(/\s+/g, " ").trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

function parseMiniInput(raw) {
  const text = String(raw || "").trim();
  const slash = /^\/(btw|subchat|clear)(?:\s+([\s\S]*))?$/i.exec(text);
  if (!slash) return { action: "send", text };
  const cmd = slash[1].toLowerCase();
  const rest = String(slash[2] || "").trim();
  if (cmd === "clear") return { action: "clear", text: "" };
  return { action: "send", mode: cmd, text: rest };
}

function createMiniChat(opts) {
  const { coddy, apiClient, store, getSettings, inline = false, onClose } = opts;
  const doc = opts.document || globalThis.document;
  const win = doc.defaultView || globalThis.window;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  const root = el(doc, "div", "okc-root");
  root.dataset.mode = modeOfTheme(coddy.theme?.get?.());
  root.dataset.pet = getSettings().showPet === false ? "off" : "on";
  const themeHandle = coddy.theme?.onChange?.((t) => {
    root.dataset.mode = modeOfTheme(t);
  });

  const header = el(doc, "header", "okc-header");
  const brand = el(doc, "div", "okc-brand");
  brand.append(el(doc, "span", "okc-badge", "🦆"));
  const brandText = el(doc, "div", "okc-brand-text");
  brandText.append(el(doc, "b", "", "ОК, кодди · Утя"));
  const subtitle = el(doc, "small", "okc-brand-sub", "");
  brandText.append(subtitle);
  brand.append(brandText);
  const headBtns = el(doc, "div", "okc-head-buttons");
  const petToggle = button(doc, "okc-icon-btn", "🦆", () => {
    root.dataset.pet = root.dataset.pet === "off" ? "on" : "off";
    petToggle.setAttribute("aria-pressed", String(root.dataset.pet === "on"));
    duck?.setOpen(root.dataset.pet === "on");
  }, "Показать / скрыть уточку");
  petToggle.setAttribute("aria-pressed", String(root.dataset.pet === "on"));
  const insertLastBtn = button(doc, "okc-icon-btn", "↩", () => insertLastAnswer(), "Вставить последний завершённый ответ в основной ввод");
  headBtns.append(petToggle, insertLastBtn);
  if (!inline) {
    const closeBtn = button(doc, "okc-icon-btn", "×", () => onClose?.(), "Закрыть мини-чат");
    closeBtn.setAttribute("aria-label", "Закрыть мини-чат");
    headBtns.append(closeBtn);
  }
  header.append(brand, headBtns);

  const tabs = el(doc, "div", "okc-tabs");
  tabs.setAttribute("role", "tablist");
  const tabBtw = button(doc, "okc-tab", "💬 /btw", () => switchMode("btw"), "Боковой вопрос вне истории (как /btw в Claude Code)");
  const tabSub = button(doc, "okc-tab", "🦆 Subchat · ask", () => switchMode("subchat"), "Дочерний сабчат в режиме ask (как в Kimi)");
  const openExtBtn = button(doc, "okc-icon-btn", "↗", () => {
    const sid = store.subchatIds[parentKey()];
    if (sid) coddy.nav?.openSession?.(sid);
    else notifyToast("Сабчат ещё не создан — задайте первый вопрос");
  }, "Открыть сабчат полноэкранно в Coddy");
  const clearBtn = button(doc, "okc-icon-btn", "🧹", () => void clearCurrentThread(), "Очистить текущий тред");
  const modelSelect = el(doc, "select", "okc-model-select");
  modelSelect.setAttribute("aria-label", "Модель мини-чата");
  tabs.append(tabBtw, tabSub, openExtBtn, clearBtn, modelSelect);

  const petHost = el(doc, "div");
  const feed = el(doc, "div", "okc-feed");
  feed.setAttribute("role", "log");
  feed.setAttribute("aria-live", "polite");

  const ticketRow = el(doc, "div", "okc-ticket-row okc-chat-only");
  const ticketLabel = el(doc, "label");
  const ticketCheck = el(doc, "input");
  ticketCheck.type = "checkbox";
  ticketLabel.append(ticketCheck, el(doc, "span", "", "Отправить тикет"));
  const ticketInfo = el(doc, "span", "okc-ticket-info", "черновик");
  const shotBtn = button(doc, "okc-ticket-shot", "📸 Скриншот", () => { void onScreenshotButton(); }, "Сделать снимок экрана или прикрепить скриншот из буфера/файла");
  ticketRow.append(ticketLabel, shotBtn, ticketInfo);

  const composer = el(doc, "div", "okc-composer okc-chat-only");
  const attachPreview = el(doc, "div", "okc-attach-preview");
  const attachName = el(doc, "span", "okc-attach-name");
  const removeAttach = button(doc, "okc-mini-btn", "×", () => setAttachment(null), "Убрать вложение");
  attachPreview.append(attachName, removeAttach);
  const fileInput = el(doc, "input");
  fileInput.type = "file";
  fileInput.multiple = true;
  fileInput.hidden = true;

  const inputRow = el(doc, "div", "okc-input-row");
  const attachBtn = button(doc, "okc-attach-btn", "📎", () => fileInput.click(), "Прикрепить файл (1 на сообщение)");
  const input = el(doc, "textarea", "okc-input");
  input.rows = 2;
  input.setAttribute("aria-label", "Сообщение в мини-чат");
  const sendBtn = button(doc, "okc-send", "Отправить", () => submit());
  inputRow.append(attachBtn, input, sendBtn);
  const pasteHintAtMount = getPlatformHints().pasteShortcut;
  const disclaimer = el(doc, "div", "okc-disclaimer", `Enter — отправить · ${pasteHintAtMount} скриншот из буфера · 📸 снимок экрана · /btw, /subchat, /clear · Alt+Shift+K`);
  composer.append(attachPreview, fileInput, inputRow, disclaimer);

  const statusLine = el(doc, "div", "okc-status-line");
  statusLine.style.display = "none";
  const statusText = el(doc, "span", "", "Утя думает…");
  statusLine.append(el(doc, "span", "okc-dot"), statusText, button(doc, "okc-mini-btn", "Стоп", () => turnAbort?.abort()));
  composer.prepend(statusLine);

  let localMode = "btw";
  let duck = null;
  let pending = false;
  let turnAbort = null;
  let destroyed = false;
  let catalogCache = null;
  let attachedFiles = [];
  let subchatLoadedFor = "";

  root.append(header, tabs, petHost, feed, ticketRow, composer);

  function parentKey() {
    return coddy.sessions.current() || coddy.nav?.currentRoute?.()?.sessionId || "__none__";
  }
  function currentSubchatId() {
    return store.subchatIds[parentKey()] || "";
  }
  function isCurrentView(key, mode) {
    return !destroyed && parentKey() === key && localMode === mode;
  }
  function currentRenderedList() {
    if (localMode === "btw") return store.getBtwThread(parentKey());
    const sid = currentSubchatId();
    if (sid) return store.getSubchatThread(sid);
    return store.unsavedSubchats.get(parentKey()) || [];
  }
  function ensureCurrentList() {
    const list = currentRenderedList();
    if (localMode === "subchat" && !currentSubchatId() && !store.unsavedSubchats.has(parentKey())) {
      store.unsavedSubchats.set(parentKey(), list);
    }
    return list;
  }

  function renderAttachChips() {
    attachPreview.replaceChildren();
    attachPreview.classList.toggle("visible", attachedFiles.length > 0);
    attachedFiles.forEach((file, i) => {
      const chip = el(doc, "span", "okc-file-tag", `📎 ${file.name} (${Math.ceil(file.size / 1024)} КБ)`);
      chip.append(button(doc, "okc-mini-btn", "×", () => {
        attachedFiles = attachedFiles.filter((_, idx) => idx !== i);
        fileInput.value = "";
        renderAttachChips();
      }, "Убрать файл"));
      attachPreview.append(chip);
    });
  }

  function setAttachment(file) {
    attachedFiles = file ? [file] : [];
    fileInput.value = "";
    renderAttachChips();
  }

  function addAttachments(files) {
    const incoming = Array.from(files || []).filter(Boolean);
    const room = 8 - attachedFiles.length;
    if (room <= 0) { notifyToast("Максимум 8 файлов на сообщение"); return; }
    const added = incoming.slice(0, room);
    attachedFiles = [...attachedFiles, ...added];
    fileInput.value = "";
    renderAttachChips();
    if (added.length) duck?.performTrick("heart");
  }

  let shotCard = null;

  function closeShotCard() {
    if (!shotCard) return;
    shotCard.remove();
    shotCard = null;
  }

  function attachFromEvent(e) {
    const items = Array.from(e.clipboardData?.items || []).filter((it) => it.kind === "file");
    const files = items.map((it, i) => {
      const blob = it.getAsFile();
      if (!blob || !(it.type || blob.type || "").startsWith("image/")) return null;
      const type = it.type || blob.type || "image/png";
      const ext = type.includes("jpeg") ? "jpg" : type.includes("webp") ? "webp" : "png";
      return new File([blob], `screenshot-paste-${Date.now()}-${i}.${ext}`, { type });
    }).filter(Boolean);
    if (!files.length) return false;
    e.preventDefault();
    addAttachments(files);
    closeShotCard();
    input.focus();
    notifyToast(`Скриншот прикреплён (${files.length}) — отправьте, когда будете готовы`);
    return true;
  }

  function openShotCard() {
    closeShotCard();
    shotCard = el(doc, "div", "okc-shot-card");
    const head = el(doc, "div", "okc-shot-card-head");
    head.append(el(doc, "span", "", "Приложить скриншот"), button(doc, "okc-mini-btn", "×", () => closeShotCard(), "Закрыть"));
    const keys = el(doc, "div", "okc-shot-keys");
    const ph = getPlatformHints();
    keys.append(el(doc, "div", "", ph.intro));
    for (const sc of ph.shortcuts) {
      const line = el(doc, "div");
      line.append(el(doc, "code", "", sc.keys), el(doc, "span", "", sc.label));
      keys.append(line);
    }

    const zone = el(doc, "div", "okc-shot-zone");
    zone.tabIndex = 0;
    zone.append(el(doc, "b", "", `Нажмите сюда и нажмите ${ph.pasteShortcut}`), el(doc, "span", "", "Скриншот из буфера обмена сразу прикрепится к сообщению"));

    const actions = el(doc, "div", "okc-shot-actions");
    actions.append(button(doc, "okc-shot-primary", "Вставить из буфера", async () => {
      const f = await readClipboardImageToFile();
      if (f) {
        addAttachments([f]);
        closeShotCard();
        notifyToast("Скриншот из буфера прикреплён");
      } else {
        zone.focus();
        notifyToast(`Нажмите ${getPlatformHints().pasteShortcut} — буфер читается по клавишам`);
      }
    }));
    actions.append(button(doc, "", "Выбрать файл скриншота…", () => {
      const picker = el(doc, "input");
      picker.type = "file";
      picker.accept = "image/*";
      picker.multiple = true;
      picker.style.display = "none";
      root.append(picker);
      picker.addEventListener("change", () => {
        const picked = Array.from(picker.files || []);
        picker.remove();
        if (picked.length) {
          addAttachments(picked);
          closeShotCard();
          notifyToast(`Файл скриншота прикреплён (${picked.length})`);
        }
      });
      picker.click();
    }));
    if (isDisplayCaptureSupported()) actions.append(button(doc, "", "Захват экрана через браузер", () => { closeShotCard(); void tryDisplayCapture(); }));

    zone.addEventListener("paste", (e) => { attachFromEvent(e); }, { signal });
    zone.addEventListener("keydown", (e) => { e.stopPropagation(); }, { signal });
    shotCard.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeShotCard(); } }, { signal });
    shotCard.append(head, keys, zone, actions);
    root.append(shotCard);
    zone.focus();
  }

  async function tryDisplayCapture() {
    try {
      const file = await captureScreenshotToFile({ doc, win });
      addAttachments([file]);
      notifyToast("Снимок экрана приложен — отправится только по вашему клику");
    } catch (err) {
      if (err?.name === "NotAllowedError" || err?.name === "AbortError") notifyToast("Доступ к экрану не предоставлен — снимок отменён");
      else openShotCard();
    }
  }

  function onScreenshotButton() {
    if (isDisplayCaptureSupported()) void tryDisplayCapture();
    else openShotCard();
  }

  fileInput.addEventListener("change", () => {
    const files = Array.from(fileInput.files || []);
    const big = files.find((f) => f.size > 8 * 1024 * 1024);
    if (big) {
      notifyToast(`Файл ${big.name} больше 8 МБ — выберите файл поменьше`);
      fileInput.value = "";
      return;
    }
    addAttachments(files);
  }, { signal });

  input.addEventListener("paste", (e) => {
    const items = Array.from(e.clipboardData?.items || []).filter((it) => it.kind === "file" && it.type?.startsWith("image/"));
    if (!items.length) return;
    e.preventDefault();
    const files = items.map((it, i) => {
      const blob = it.getAsFile();
      if (!blob) return null;
      const ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
      return new File([blob], `clipboard-shot-${Date.now()}-${i}.${ext}`, { type: blob.type });
    }).filter(Boolean);
    addAttachments(files);
    notifyToast(`Вставлено скриншотов: ${files.length} — приложатся при отправке`);
  }, { signal });

  ticketCheck.addEventListener("change", () => {
    ticketInfo.textContent = ticketCheck.checked ? "соберётся из ответа" : "черновик";
    sendBtn.textContent = ticketCheck.checked ? "Создать" : "Отправить";
    duck?.performTrick(ticketCheck.checked ? "magic" : "wave");
  }, { signal });

  function notifyToast(text) {
    opts.notify?.(text);
  }

  function updateChrome() {
    tabBtw.setAttribute("aria-selected", String(localMode === "btw"));
    tabSub.setAttribute("aria-selected", String(localMode === "subchat"));
    modelSelect.style.display = "";
    clearBtn.style.display = "";
    openExtBtn.style.display = localMode === "subchat" ? "" : "none";
    input.placeholder = localMode === "btw"
      ? "Боковой вопрос /btw (не пишется в основной чат)…"
      : "Сабчат в режиме ask (только чтение)…";
    subtitle.textContent = localMode === "btw"
      ? "/btw · снимок сессии уходит выбранной модели, но не в историю"
      : `Subchat · ask${currentSubchatId() ? " · связан" : " · новый"}`;
  }

  async function ensureCatalog() {
    if (!catalogCache) catalogCache = await apiClient.listCatalogModels();
    return (catalogCache || []).filter(nonProfile);
  }

  async function fillModelSelect() {
    const catalog = await ensureCatalog();
    if (destroyed) return;
    const current = localMode === "btw"
      ? (getSettings().btwModel || coddy.composer?.getModel?.() || "")
      : (getSettings().subchatModel || coddy.composer?.getModel?.() || "");
    const safeCurrent = nonProfile(current) ? current : "";
    const values = Array.from(new Set([safeCurrent, ...catalog].filter(nonProfile)));
    modelSelect.replaceChildren();
    for (const id of values) {
      const opt = el(doc, "option", "", id);
      opt.value = id;
      modelSelect.append(opt);
    }
    modelSelect.value = values.includes(safeCurrent) ? safeCurrent : values[0] || "";
  }

  modelSelect.addEventListener("change", () => {
    const v = modelSelect.value;
    if (!nonProfile(v)) return;
    if (localMode === "btw") {
      getSettings().btwModel = v;
      Promise.resolve(coddy.settings.set("btw-model", v)).catch(() => {});
    } else {
      getSettings().subchatModel = v;
      Promise.resolve(coddy.settings.set("subchat-model", v)).catch(() => {});
    }
  }, { signal });

  function scrollFeed() { feed.scrollTop = feed.scrollHeight; }

  function buildBubble(entry) {
    const bubble = el(doc, "div", `okc-msg${entry.role === "user" ? " user" : ""}${entry.error ? " error" : ""}`);
    appendRichText(bubble, entry.text, doc);
    if (entry.fileName) bubble.append(el(doc, "span", "okc-file-tag", `📎 ${entry.fileName}`));
    return bubble;
  }

  function buildTicketCard(entry) {
    const card = el(doc, "div", "okc-msg");
    appendRichText(card, entry.text, doc);
    const downloads = Array.isArray(entry.downloads) ? entry.downloads.filter((d) => d.dataUrl?.startsWith("data:image/")) : [];
    if (downloads.length) {
      const thumbs = el(doc, "div");
      for (const d of downloads) {
        const link = el(doc, "a", "");
        link.href = d.dataUrl;
        link.target = "_blank";
        link.rel = "noopener";
        link.title = `${d.name} — открыть полный размер`;
        const img = el(doc, "img", "okc-shot-thumb");
        img.src = d.dataUrl;
        img.alt = d.name;
        link.append(img);
        thumbs.append(link);
      }
      card.append(thumbs);
    }
    const actions = el(doc, "div", "okc-msg-foot");
    actions.append(
      button(doc, "okc-mini-btn", "В основной ввод", () => {
        coddy.composer?.insertText?.(entry.text);
        if (entry.files?.length) coddy.composer?.attachFiles?.(entry.files);
        notifyToast(entry.files?.length ? `Тикет и файлы (${entry.files.length}) добавлены в основное поле ввода` : "Тикет добавлен в черновик основного поля ввода");
      }),
      button(doc, "okc-mini-btn", "Копировать", async () => {
        try {
          const ok = await copyToClipboard(entry.text);
          notifyToast(ok ? "Тикет скопирован в буфер обмена" : "Буфер обмена недоступен — используйте «В основной ввод»");
        } catch {
          notifyToast("Буфер обмена недоступен — используйте «В основной ввод»");
        }
      }),
    );
    for (const d of downloads) {
      const a = el(doc, "a", "okc-mini-btn", `⬇ ${d.name.slice(0, 24)}`);
      a.href = d.dataUrl;
      a.download = d.name;
      actions.append(a);
    }
    if (entry.issueUrl) {
      const link = el(doc, "a", "okc-mini-btn", "Открыть issue ↗");
      link.href = entry.issueUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      actions.append(link);
    } else {
      const ghBtn = button(doc, "okc-mini-btn", "Создать GitHub issue", async () => {
        if (ghBtn.disabled || entry.issuePending) return;
        entry.issuePending = true;
        ghBtn.disabled = true;
        try {
          const settings = getSettings();
          const note = entry.files?.length
            ? "\n\n> Скриншоты и файлы из мини-чата скачайте с карточки и приложите к issue вручную (REST GitHub не встраивает локальные файлы в тело issue)."
            : "";
          const url = await apiClient.createGithubIssue({ repo: settings.githubRepo, token: settings.githubToken, title: entry.topic || "Задача из ОК, кодди", body: entry.text + note });
          entry.issueUrl = url;
          entry.issuePending = false;
          renderFeed();
        } catch (err) {
          entry.issuePending = false;
          ghBtn.disabled = false;
          notifyToast(`GitHub: ${err?.message || err}`);
        }
      });
      actions.append(ghBtn);
    }
    card.append(actions);
    return card;
  }

  function renderFeed() {
    feed.replaceChildren();
    const list = currentRenderedList();
    if (!list.length) {
      const hint = localMode === "btw"
        ? "Боковой чат как /btw в Claude Code: ответ не пишется в историю основной сессии и не мешает основному ходу. Снимок последних сообщений сессии передаётся выбранной в списке модели."
        : "Дочерний сабчат в режиме ask (как сабчат Kimi): read-only инструменты, отдельная сессия с контекстом основной. Открыть сабчат полностью — ↗.";
      feed.append(buildBubble({ role: "assistant", text: hint }));
      return;
    }
    for (const entry of list) feed.append(entry.kind === "ticket" ? buildTicketCard(entry) : buildBubble(entry));
    scrollFeed();
  }

  async function loadSubchatHistoryIfNeeded() {
    const sid = currentSubchatId();
    const forKey = parentKey();
    if (!sid || subchatLoadedFor === sid || store.getSubchatThread(sid).length) return;
    subchatLoadedFor = sid;
    try {
      const rows = await coddy.sessions.messages(sid, { limit: 60 });
      // Сервер отдаёт сообщения хронологически (от старых к новым).
      const list = Array.from(rows || [])
        .filter((m) => (m.role === "user" || m.role === "assistant") && extractMessageText(m))
        .map((m) => ({ role: m.role, text: m.role === "user" ? stripParentContextBlock(extractMessageText(m)) : extractMessageText(m) }))
        .filter((m) => m.text);
      if (currentSubchatId() === sid && store.getSubchatThread(sid).length === 0) {
        store.subchatMessages.set(sid, list);
        if (localMode === "subchat") renderFeed();
      }
    } catch {
      subchatLoadedFor = "";
      if (store.subchatIds[forKey] === sid) {
        store.saveSubchatId(forKey, "");
        if (!destroyed && parentKey() === forKey) { renderFeed(); updateChrome(); }
        notifyToast("Связанный сабчат недоступен — связка сброшена");
      }
    }
  }

  function switchMode(mode) {
    localMode = mode === "subchat" ? "subchat" : "btw";
    updateChrome();
    void fillModelSelect();
    renderFeed();
    if (localMode === "subchat") void loadSubchatHistoryIfNeeded();
  }

  function insertLastAnswer() {
    const last = currentRenderedList().filter((m) => m.role === "assistant" && !m.error && !m.kind && m.text && m.text !== "…").slice(-1)[0];
    if (!last) {
      notifyToast("В этом треде пока нет завершённого ответа");
      return;
    }
    coddy.composer?.insertText?.(last.text);
    notifyToast("Ответ добавлен в черновик основного поля ввода");
  }

  async function clearCurrentThread() {
    if (pending) return;
    const key = parentKey();
    if (localMode === "btw") store.btwThreads.delete(key);
    else {
      const sid = currentSubchatId();
      if (sid) {
        try { await coddy.sessions.archive(sid, true); }
        catch { notifyToast("Не удалось архивировать сабчат — связка оставлена"); return; }
      }
      store.saveSubchatId(key, "");
      if (sid) store.subchatMessages.delete(sid);
      store.unsavedSubchats.delete(key);
      subchatLoadedFor = "";
      notifyToast("Сабчат отвязан и перемещён в архив (доступен в истории)");
    }
    renderFeed();
    updateChrome();
    duck?.performTrick("flip");
  }

  function readFileDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
      reader.readAsDataURL(file);
    });
  }

  async function sendToTicket(topic, details, targetList = null, originKey = "", opts = {}) {
    const list = targetList || ensureCurrentList();
    const info = await apiClient.currentSessionInfo(originKey && originKey !== "__none__" ? originKey : null);
    const files = Array.isArray(opts.files) ? opts.files : [];
    const downloads = (opts.images || []).map((img, i) => ({ name: img.name || `screenshot-${i + 1}.png`, dataUrl: img.data_url })).filter((d) => d.dataUrl);
    const filesInfo = (opts.filesInfo || []).map((f) => ({ ...f }));
    const model = opts.model || modelSelect.value || settingsFallbackModel();

    let body = "";
    statusLine.style.display = "flex";
    statusText.textContent = "Тикет: сбор диагностики и обзор документации…";
    try {
      const [diagnosticsText, docs] = await Promise.all([
        collectDiagnostics(coddy, originKey || info.sessionId, opts.localMode || localMode),
        collectDocsExcerpts(info.cwd, opts.question || topic),
      ]);
      const promptText = buildTicketUserPrompt({
        question: opts.question || topic,
        exchanges: opts.exchanges || [],
        diagnosticsText,
        docsText: docs.text,
        filesInfo,
        sessionInfo: info,
      });
      const callOpts = { model, instructions: TICKET_SYSTEM_PROMPT, question: promptText, signal: opts.signal };
      try {
        body = await apiClient.directComplete({ ...callOpts, images: opts.images || [] });
      } catch (err) {
        if ((opts.images || []).length && /takes no images|multimodal|inline_files/i.test(String(err?.message || err))) {
          body = await apiClient.directComplete({ ...callOpts, images: [] });
        } else {
          throw err;
        }
      }
      body = body.replace(/^```(?:markdown|md)?\s*\n?/, "").replace(/\n?```$/, "").trim();
      if (!body.startsWith("###")) body = `### Задача\n${shortTitle(topic)}\n\n` + body;
      body += `\n\n<!-- Сессия: ${info.sessionId || "—"}; документация прочитана: ${docs.files.join(", ") || "не найдена"} -->`;
    } catch (err) {
      const diagnosticsFallback = await collectDiagnostics(coddy, originKey || info.sessionId, opts.localMode || localMode).catch(() => "");
      body = formatTicketMarkdown({ topic, details, parentTitle: info.title, sessionId: info.sessionId });
      if (diagnosticsFallback) body += `\n\n### Диагностика окружения\n${diagnosticsFallback}\n\n> Итог собран шаблоном: модель не вернула структурированный обзор (${String(err?.message || err).slice(0, 160)}).`;
      if (!docsMentioned(body)) body += `\n\n### Приложения\n${filesInfo.map((f) => `- ${f.name}`).join("\n") || "Скриншоты не приложены."}`;
    } finally {
      statusText.textContent = "Утя думает…";
    }

    const entry = { role: "assistant", kind: "ticket", topic: shortTitle(topic), text: body, files, downloads };
    list.push(entry);
    if (!targetList || list === currentRenderedList()) {
      updateChrome();
      renderFeed();
    }
    duck?.performTrick("confetti");
  }

  function docsMentioned(text) { return text.includes("### Приложения"); }
  function settingsFallbackModel() { return coddy.composer?.getModel?.() || ""; }

  async function readAttachment() {
    const files = attachedFiles.slice();
    if (!files.length) return { fileName: "", fileText: "", images: [], files: [], filesInfo: [], previews: [] };
    const images = [];
    const textParts = [];
    const filesInfo = [];
    const imageFiles = files.filter((f) => f.type.startsWith("image/"));
    for (const file of files) {
      if (file.type.startsWith("image/")) {
        if (file.size > 8 * 1024 * 1024) throw new Error(`Картинка ${file.name} больше 8 МБ`);
        const dataUrl = await readFileDataUrl(file);
        images.push({ name: file.name, data_url: dataUrl });
        filesInfo.push({ name: file.name, kind: "скриншот/изображение", sizeKb: Math.ceil(file.size / 1024), note: "прикреплён к сообщению как изображение" });
      } else {
        if (file.size > 360 * 1024) throw new Error(`Текстовый файл ${file.name} слишком большой — максимум ${MAX_TEXT_FILE_CHARS} символов`);
        const text = await file.text();
        if (text.length > MAX_TEXT_FILE_CHARS) throw new Error(`В файле ${file.name} ${text.length} символов — лимит ${MAX_TEXT_FILE_CHARS}`);
        textParts.push(`=== ${file.name} ===\n${text}`);
        filesInfo.push({ name: file.name, kind: "текстовый файл", sizeKb: Math.ceil(file.size / 1024), note: "содержимое передано текстом в сообщении" });
      }
    }
    void imageFiles;
    return {
      fileName: files.map((f) => f.name).join(", ").slice(0, 140),
      fileText: textParts.join("\n\n"),
      images,
      files,
      filesInfo,
    };
  }

  function pickDirectModel(catalog, candidates) {
    const clean = candidates.filter(nonProfile);
    for (const id of clean) if (!catalog.length || catalog.includes(id)) return id;
    return catalog[0] || "";
  }

  function setPending(value, controller, label = "Утя думает…") {
    if (duck) duck.setOpen(!destroyed && root.dataset.pet === "on");
    pending = value;
    statusLine.style.display = value ? "flex" : "none";
    statusText.textContent = label;
    sendBtn.disabled = value;
    if (!value && turnAbort === controller) turnAbort = null;
  }

  async function submit() {
    if (pending || destroyed) return;
    const parsed = parseMiniInput(input.value);
    if (parsed.action === "clear") { void clearCurrentThread(); input.value = ""; return; }
    if (parsed.mode) switchMode(parsed.mode);
    const rawInputText = input.value;
    const submitTicket = ticketCheck.checked;

    // Снимок контекста и блокировка берутся СИНХРОННО, до первого await.
    const submitMode = localMode;
    const key = parentKey();
    const sidAtStart = currentSubchatId();
    const controller = new AbortController();
    turnAbort = controller;
    setPending(true, controller);
    const selectedModelAtStart = modelSelect.value;
    input.value = "";

    try {
      const payload = await readAttachment();
      const settings = getSettings();
      const catalog = await ensureCatalog();
      const question = parsed.text;
      if (!question && !payload.fileText && !payload.images.length) {
        input.value = rawInputText;
        duck?.performTrick("tongue");
        notifyToast("Напишите вопрос или приложите файл");
        return;
      }
      if (controller.signal.aborted || destroyed) return;
      const ctxInfo = await apiClient.parentContext(key);
      if (controller.signal.aborted || destroyed) return;

      if (submitMode === "btw") {
        await runBtwTurn({ key, question, payload, settings, catalog, ctxInfo, controller, selectedModel: selectedModelAtStart, submitTicket });
      } else {
        await runSubchatTurn({ key, sidAtStart, question, payload, settings, catalog, ctxInfo, controller, selectedModel: selectedModelAtStart, submitTicket });
      }
    } catch (err) {
      if (!input.value) input.value = rawInputText;
      notifyToast(`Не удалось подготовить отправку: ${err?.message || err}`);
    } finally {
      if (turnAbort === controller) setPending(false, controller);
    }
  }

  function updateBubble(bubble, text, extraClass) {
    if (!bubble.isConnected) return;
    bubble.replaceChildren();
    appendRichText(bubble, text, doc);
    bubble.classList.toggle("error", Boolean(extraClass));
  }

  async function runBtwTurn({ key, question, payload, settings, catalog, ctxInfo, controller, selectedModel, submitTicket }) {
    const thread = store.getBtwThread(key);
    const displayText = question || "Посмотри приложенный файл.";
    const modelPrompt = buildBtwInput(question, payload.fileText, payload.fileName);
    const history = thread
      .filter((m) => !m.error && !m.failedTurn && !m.kind && (m.role === "user" || m.role === "assistant"))
      .slice(-38)
      .map((m) => ({ role: m.role, text: m.modelText || m.text }));
    const model = pickDirectModel(catalog, [selectedModel, settings.btwModel, coddy.composer?.getModel?.()]);
    if (!nonProfile(model)) throw new Error("Не выбрана прямая модель для /btw (профили agent/plan/ask недопустимы)");

    const userEntry = { role: "user", text: displayText, modelText: modelPrompt, fileName: payload.fileName };
    store.appendBtw(key, userEntry);
    setAttachment(null);
    if (isCurrentView(key, "btw")) renderFeed();
    const bubble = buildBubble({ role: "assistant", text: "…" });
    if (isCurrentView(key, "btw")) { feed.append(bubble); scrollFeed(); }
    duck?.performTrick(submitTicket ? "magic" : "flip");
    let lastPaint = 0;

    try {
      const instructions = [
        "Ты — боковой помощник /btw в Coddy. Отвечай кратко и по делу: пользователь задаёт боковой вопрос параллельно основной работе.",
        "Инструменты не вызывай и ничего не меняй — отвечай по переданному снимку контекста. Ответ не добавляется в историю основной сессии.",
        `\nСнимок основной сессии:\n${ctxInfo.summary || "контекст сессии не передан"}`,
      ].join("\n");
      const answer = await apiClient.directComplete({
        model,
        instructions,
        history,
        question: modelPrompt,
        images: payload.images,
        reasoning: settings.btwReasoning || "",
        signal: controller.signal,
        onDelta: (_d, full) => {
          const now = Date.now();
          if (now - lastPaint > 100) {
            lastPaint = now;
            updateBubble(bubble, full, false);
            if (bubble.isConnected) scrollFeed();
          }
        },
        onTool: (name) => { if (!destroyed) statusText.textContent = `Инструмент: ${name}`; },
      });
      store.appendBtw(key, { role: "assistant", text: answer });
      if (isCurrentView(key, "btw")) renderFeed();
      if (submitTicket) {
        await sendToTicket(shortTitle(question), `Вопрос: ${displayText}\n\nОтвет:\n${answer}`, thread, key, { question: displayText, exchanges: thread, files: payload.files, images: payload.images, filesInfo: payload.filesInfo, model, localMode: "btw", signal: controller.signal });
      } else if (!destroyed) duck?.performTrick("wave");
    } catch (err) {
      const text = err?.name === "AbortError" ? "Остановлено пользователем." : `Ошибка /btw: ${err?.message || err}`;
      // Ошибка видна пользователю в треде, но помечена error/kind и исключается из истории модели.
      userEntry.failedTurn = true;
      store.appendBtw(key, { role: "assistant", kind: "error-note", error: true, text });
      if (isCurrentView(key, "btw")) renderFeed();
      else updateBubble(bubble, text, err?.name !== "AbortError");
    }
  }

  async function runSubchatTurn({ key, sidAtStart, question, payload, settings, catalog, ctxInfo, controller, selectedModel, submitTicket }) {
    const isFirst = !sidAtStart;
    if (key !== "__none__" && (ctxInfo.error || !ctxInfo.cwd)) {
      throw new Error(`Сабчат не создан: папка проекта или контекст основной сессии недоступны (${ctxInfo.error || "нет cwd"}). Повторите, когда сессия загрузится.`);
    }
    if (!sidAtStart && store.subchatLocks?.has(key)) throw new Error("В этой сессии уже создаётся первый сабчат — подождите завершения.");
    if (!store.subchatLocks) store.subchatLocks = new Set();
    store.subchatLocks.add(key);
    try {
      await runSubchatTurnInner({ key, sidAtStart, question, payload, settings, catalog, ctxInfo, controller, selectedModel, submitTicket, isFirst });
    } finally {
      store.subchatLocks.delete(key);
    }
  }

  async function runSubchatTurnInner({ key, sidAtStart, question, payload, settings, catalog, ctxInfo, controller, selectedModel, submitTicket, isFirst }) {
    const model = catalog.includes(selectedModel) && nonProfile(selectedModel)
      ? selectedModel
      : pickDirectModel(catalog, [selectedModel, settings.subchatModel, coddy.composer?.getModel?.()]);
    const prompt = buildSubchatPrompt(question, ctxInfo.summary, isFirst, payload.fileText, payload.fileName);

    // Свежий массив на нового ребёнка (без общего ключа "__new__").
    const localList = sidAtStart ? store.getSubchatThread(sidAtStart) : (store.unsavedSubchats.get(key) || []);
    localList.push({ role: "user", text: question || "Прикрепляю файл", fileName: payload.fileName });
    if (!sidAtStart) store.unsavedSubchats.set(key, localList);
    setAttachment(null);
    if (isCurrentView(key, "subchat")) renderFeed();
    const bubble = buildBubble({ role: "assistant", text: "…" });
    if (isCurrentView(key, "subchat")) { feed.append(bubble); scrollFeed(); }
    duck?.performTrick("dance");
    let lastPaint = 0;
    let boundSessionId = sidAtStart;
    let allocatedSid = sidAtStart || "";

    let currentList = localList;
    const bindToSession = (newSid) => {
      if (!newSid) return currentList;
      if (boundSessionId !== newSid) {
        boundSessionId = newSid;
        const existing = store.subchatMessages.get(newSid);
        if (existing && existing !== currentList) {
          for (const item of currentList) if (!existing.includes(item)) existing.push(item);
          currentList = existing;
        } else {
          store.subchatMessages.set(newSid, currentList);
        }
      } else {
        store.subchatMessages.set(newSid, currentList);
      }
      store.saveSubchatId(key, newSid);
      if (store.unsavedSubchats.get(key) === localList) store.unsavedSubchats.delete(key);
      return currentList;
    };

    try {
      const result = await apiClient.subchatAsk({
        sessionId: sidAtStart || "",
        model: model || "",
        text: prompt,
        images: payload.images,
        cwd: ctxInfo.cwd,
        signal: controller.signal,
        onSessionId: (newSid) => {
          // До успешного первого ответа id только запоминаем в локальной переменной.
          allocatedSid = newSid;
        },
        onDelta: (_d, full) => {
          const now = Date.now();
          if (now - lastPaint > 120) {
            lastPaint = now;
            updateBubble(bubble, full, false);
            if (bubble.isConnected) scrollFeed();
          }
        },
        onTool: (name) => { if (!destroyed) statusText.textContent = `Subchat · read: ${name}`; },
      });
      const targetList = bindToSession(result.sessionId || allocatedSid);
      const finalSid = boundSessionId || "";
      targetList.push({ role: "assistant", text: result.text });
      if (!destroyed && isCurrentView(key, "subchat")) renderFeed();
      if (!destroyed) updateChrome();
      if (finalSid && isFirst) {
        try { await Promise.resolve(coddy.sessions.rename?.(finalSid, `↳ Subchat: ${shortTitle(question)}`)); } catch { /* некритично */ }
      }
      if (submitTicket) await sendToTicket(shortTitle(question), result.text, targetList, key, { question: question || "Описать вопрос из сабчата", exchanges: targetList, files: payload.files, images: payload.images, filesInfo: payload.filesInfo, model, localMode: "subchat", signal: controller.signal });
      else if (!destroyed) duck?.performTrick("wave");
    } catch (err) {
      const message = err?.name === "AbortError" ? "Остановлено пользователем." : `Ошибка сабчата: ${err?.message || err}`;
      const list = sidAtStart ? store.getSubchatThread(sidAtStart) : (store.unsavedSubchats.get(key) || localList);
      list.push({ role: "assistant", kind: "error-note", error: true, text: message });
      if (isCurrentView(key, "subchat")) renderFeed();
      else updateBubble(bubble, message, err?.name !== "AbortError");
    }
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void submit();
    }
  }, { signal });
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 96)}px`;
  }, { signal });

  // Escape закрывает мини-чат только когда фокус внутри него — Esc в основном чате его не трогает.
  doc.addEventListener("paste", (e) => { if (shotCard) attachFromEvent(e); }, { signal });
  doc.addEventListener("paste", (e) => { if (shotCard) attachFromEvent(e); }, { signal });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !inline) {
      e.stopPropagation();
      onClose?.();
    }
  }, { signal });

  if (!inline) {
    header.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, select")) return;
      const overlayBox = root.closest(".extension-overlay") || root.parentElement;
      if (!overlayBox) return;
      const rect = overlayBox.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const startRight = win.innerWidth - rect.right;
      const startBottom = win.innerHeight - rect.bottom;
      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        overlayBox.style.left = "auto";
        overlayBox.style.top = "auto";
        overlayBox.style.right = `${Math.max(4, Math.min(win.innerWidth - rect.width - 4, startRight - dx))}px`;
        overlayBox.style.bottom = `${Math.max(4, Math.min(win.innerHeight - rect.height - 4, startBottom - dy))}px`;
      };
      const onUp = () => {
        win.removeEventListener("pointermove", onMove);
        win.removeEventListener("pointerup", onUp);
      };
      win.addEventListener("pointermove", onMove, { signal });
      win.addEventListener("pointerup", onUp, { signal });
    }, { signal });
  }

  duck = mountDuckStage(petHost, root, { signal, autoplay: getSettings().autoplayTricks !== false });
  const detailsNode = Array.from(root.children).find((n) => n.tagName === "DETAILS" && n.classList.contains("okc-pet-controls")) || doc.createDocumentFragment();
  root.append(header, tabs, petHost, detailsNode, feed, ticketRow, composer);

  updateChrome();
  void fillModelSelect();
  renderFeed();
  void loadSubchatHistoryIfNeeded();

  return {
    root,
    runTrick(name) {
      const raw = String(name || "dance");
      const mapped = raw === "disco" ? "dance" : raw;
      duck?.performTrick(mapped);
      const node = root.querySelector(".ok-duck") || root.querySelector(".okc-duck-wrap");
      if (node) node.dataset.trick = raw;
    },
    focusInput() {
      if (!destroyed) input.focus();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try { turnAbort?.abort(); } catch { /* уже отменён */ }
      duck?.destroy();
      if (typeof themeHandle === "function") themeHandle(); else themeHandle?.remove?.();
      closeShotCard();
      lifecycle.abort();
      root.remove();
    },
  };
}

// ---- src/uiStore.js ----
const LS_KEY = "ok-coddy:subchats:v1";

function createChatStore() {
  let subchatIds = {};
  try {
    subchatIds = JSON.parse(globalThis.localStorage?.getItem(LS_KEY) || "{}") || {};
  } catch {
    subchatIds = {};
  }
  return {
    mode: "btw",
    btwThreads: new Map(),
    subchatMessages: new Map(),
    unsavedSubchats: new Map(),
    subchatIds,
    saveSubchatId(parentKey, sessionId) {
      if (sessionId) this.subchatIds[parentKey] = sessionId;
      else delete this.subchatIds[parentKey];
      try {
        globalThis.localStorage?.setItem(LS_KEY, JSON.stringify(this.subchatIds));
      } catch { /* приватный режим */ }
    },
    getBtwThread(key) {
      if (!this.btwThreads.has(key)) this.btwThreads.set(key, []);
      return this.btwThreads.get(key);
    },
    appendBtw(key, entry) {
      const thread = this.getBtwThread(key);
      thread.push(entry);
      if (thread.length > MAX_BTW_MESSAGES) thread.splice(0, thread.length - MAX_BTW_MESSAGES);
    },
    getSubchatThread(sessionId) {
      if (!this.subchatMessages.has(sessionId)) this.subchatMessages.set(sessionId, []);
      return this.subchatMessages.get(sessionId);
    },
  };
}

// ---- src/main.js ----
const SETTINGS_DEFAULTS = {
  "btw-model": "",
  "btw-reasoning": "",
  "subchat-model": "kimi/kimi-for-coding",
  "github-repo": "",
  "github-token": "",
  "autoplay-tricks": true,
  "show-pet": true,
};

function camelSettings(values) {
  return {
    btwModel: values["btw-model"] || "",
    btwReasoning: values["btw-reasoning"] || "",
    subchatModel: values["subchat-model"] || "",
    githubRepo: values["github-repo"] || "",
    githubToken: values["github-token"] || "",
    autoplayTricks: values["autoplay-tricks"] !== false,
    showPet: values["show-pet"] !== false,
  };
}

async function activate(coddy) {
  const rawSettings = { ...SETTINGS_DEFAULTS };
  await Promise.all(Object.keys(SETTINGS_DEFAULTS).map(async (key) => {
    try {
      const value = await coddy.settings.get(key);
      if (value !== undefined && value !== null) rawSettings[key] = value;
    } catch { /* defaults stay */ }
  }));
  const settings = camelSettings(rawSettings);
  const getSettings = () => settings;
  const apiClient = createApiClient(coddy);
  const store = createChatStore();

  const sectionHandle = coddy.settings.registerSection({ id: "ok-coddy", title: "ОК, кодди" });
  const fields = [
    { id: "btw-model", title: "Модель /btw", type: "string", default: "", description: "Пусто — модель текущей сессии. Вызов идёт мимо истории основной сессии." },
    { id: "btw-reasoning", title: "Reasoning для /btw", type: "string", default: "", description: "Пусто — дефолт модели. Например low для более быстрых ответов." },
    { id: "subchat-model", title: "Модель сабчата", type: "string", default: "kimi/kimi-for-coding", description: "Сабчат всегда работает в режиме ask (только чтение)." },
    { id: "github-repo", title: "GitHub репозиторий для тикетов", type: "string", default: "", description: "Формат owner/repo. Пусто — тикет только вставляется в основной ввод или копируется." },
    { id: "github-token", title: "GitHub token для issues", type: "string", default: "", description: "Scopes repo (приватные) или public_repo. Отправляется только на api.github.com по клику." },
    { id: "autoplay-tricks", title: "Автопоказ трюков уточки", type: "boolean", default: true },
    { id: "show-pet", title: "Показывать сцену с уточкой", type: "boolean", default: true },
  ].map((f) => ({ ...f, section: "ok-coddy" }));
  const fieldHandles = fields.map((f) => coddy.settings.registerField(f));

  async function reloadSettings() {
    for (const key of Object.keys(SETTINGS_DEFAULTS)) {
      try {
        const v = await coddy.settings.get(key);
        rawSettings[key] = v !== undefined && v !== null ? v : SETTINGS_DEFAULTS[key];
      } catch { /* keep current */ }
    }
    Object.assign(settings, camelSettings(rawSettings));
  }

  const toasts = new Set();
  function showToast(text) {
    const doc = document;
    const toast = el(doc, "div");
    toast.textContent = String(text);
    Object.assign(toast.style, {
      position: "fixed", left: "50%", bottom: "96px", transform: "translateX(-50%)",
      zIndex: "2000", padding: "8px 14px", borderRadius: "10px", maxWidth: "min(560px, 90vw)",
      background: "var(--coddy-glass-panel-bg, rgba(24,24,30,.96))", color: "var(--text, #f4f4f5)",
      border: "1px solid var(--coddy-glass-panel-border, rgba(255,255,255,.15))",
      boxShadow: "0 12px 40px rgba(0,0,0,.4)", font: "12px/1.4 system-ui, sans-serif", pointerEvents: "none",
    });
    doc.body.append(toast);
    toasts.add(toast);
    setTimeout(() => { toasts.delete(toast); toast.remove(); }, 3400);
  }

  let overlayHandle = null;
  let activeChat = null;
  let disposed = false;

  function closeOverlay() {
    const handle = overlayHandle;
    overlayHandle = null;
    activeChat = null;
    try { handle?.remove(); } catch { /* already closed */ }
  }

  function makeChat(element, mountApi, inline) {
    const chat = createMiniChat({
      coddy: mountApi || coddy,
      apiClient,
      store,
      getSettings,
      inline,
      onClose: inline ? null : closeOverlay,
      notify: showToast,
    });
    element.append(chat.root);
    return chat;
  }

  function openOverlay() {
    if (disposed) return;
    if (overlayHandle) {
      activeChat?.focusInput();
      return;
    }
    void reloadSettings();
    overlayHandle = coddy.ui.openOverlay({
      id: "mini-chat",
      position: { right: 20, bottom: 112 },
      mount(element, mountApi) {
        const chat = makeChat(element, mountApi, false);
        activeChat = chat;
        chat.focusInput();
        return () => {
          chat.destroy();
          if (activeChat === chat) activeChat = null;
          overlayHandle = null;
        };
      },
    });
  }

  function toggleOverlay() {
    if (overlayHandle) closeOverlay();
    else openOverlay();
  }

  const handles = [];

  handles.push(coddy.ui.registerPanel({
    id: "ok-coddy",
    title: "ОК, кодди",
    placement: "drawer",
    hooks: ["tricks", "footer"],
    mount(element, mountApi) {
      const doc = element.ownerDocument;
      const api = mountApi || coddy;
      const wrap = el(doc, "div", "okc-inline-mount");
      element.append(wrap);
      const chat = makeChat(wrap, api, true);
      const slots = el(doc, "div");
      slots.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;justify-content:center;padding:4px 8px";
      const trickBox = el(doc, "div", "ok-trick-hooks");
      const footerBox = el(doc, "div", "ok-footer-hooks");
      slots.append(trickBox, footerBox);
      element.append(slots);
      const slotTricks = api.hooks.slot("tricks", trickBox, (cmd) => {
        const name = String(cmd && typeof cmd === "object" && "name" in cmd ? cmd.name : "dance");
        chat.runTrick(name || "dance");
      });
      const slotFooter = api.hooks.slot("footer", footerBox);
      return () => {
        slotTricks.remove();
        slotFooter.remove();
        chat.destroy();
        wrap.remove();
        slots.remove();
      };
    },
  }));

  // First menu item opens the declared panel so hooks are attached and addon invoke works.
  handles.push(coddy.ui.registerMenuItem({
    id: "open-ok-coddy-panel",
    title: "ОК, кодди — панель",
    onSelect: () => coddy.ui.openPanel("ok-coddy"),
  }));
  handles.push(coddy.ui.registerMenuItem({
    id: "open-ok-coddy",
    title: "ОК, кодди — мини-чат /btw",
    onSelect: () => { openOverlay(); },
  }));

  handles.push(coddy.ui.registerComposerControl({
    id: "ok-coddy",
    placement: "actions",
    order: 5,
    title: "ОК, кодди — мини-чат",
    mount(element) {
      const doc = element.ownerDocument;
      const btn = el(doc, "button", "okc-composer-btn", "🦆 ОК, кодди");
      btn.type = "button";
      btn.title = "Боковой вопрос /btw и сабчат ask (Alt+Shift+K)";
      btn.setAttribute("aria-label", "Открыть мини-чат ОК, кодди");
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleOverlay();
      }, { signal: coddy.signal });
      element.append(btn);
      return () => btn.remove();
    },
  }));

  handles.push(coddy.ui.registerPage({
    id: "ok-coddy",
    title: "ОК, кодди",
    mount(element, mountApi) {
      const wrap = el(element.ownerDocument, "div", "okc-inline-mount");
      element.append(wrap);
      const chat = makeChat(wrap, mountApi || coddy, true);
      return () => {
        chat.destroy();
        wrap.remove();
      };
    },
  }));

  const onKey = (e) => {
    if (e.altKey && e.shiftKey && e.code === "KeyK") {
      e.preventDefault();
      toggleOverlay();
    }
  };
  document.addEventListener("keydown", onKey, { signal: coddy.signal });

  return () => {
    disposed = true;
    closeOverlay();
    document.removeEventListener("keydown", onKey);
    for (const h of handles.reverse()) {
      try { h.remove(); } catch { /* already removed */ }
    }
    try { sectionHandle?.remove(); } catch { /* already removed */ }
    for (const f of fieldHandles) {
      try { f.remove(); } catch { /* already removed */ }
    }
    for (const t of toasts) t.remove();
    toasts.clear();
  };
}

export { activate };
