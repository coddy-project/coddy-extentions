export const EXT_ID = "ok-coddy";
export const SUBCHAT_TAG = "ok-coddy-subchat";
export const MAX_BTW_MESSAGES = 40; // 20 обменов, как Claude Code /btw помнит до очистки.
export const MAX_TEXT_FILE_CHARS = 180000;




export function extractMessageText(msg) {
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

export function extractResponseText(payload) {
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

export function stripParentContextBlock(text) {
  return String(text || "")
    .replace(/<parent-session-context>[\s\S]*?<\/parent-session-context>/g, "")
    .replace(/\n*\(Это справочный контекст основной сессии[^\n]*\)\n*/g, "\n")
    .trim();
}

export class SseParser {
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

export function decodeSseFrame(event, data) {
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

export function formatParentContext(meta, rawMessages, maxChars = 9000) {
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

export function buildBtwInput(question, fileText, fileName) {
  if (!fileText) return question;
  return `${question || "Посмотри приложенный файл и кратко прокомментируй."}\n\n${fileBlock(fileText, fileName)}`;
}

export function buildSubchatPrompt(text, parentContext, isFirst, fileText, fileName) {
  const parts = [];
  if (isFirst && parentContext) {
    parts.push(`<parent-session-context>\n${parentContext}\n</parent-session-context>\n(Это справочный контекст основной сессии. Твой ответ остаётся в отдельном сабчате.)`);
  }
  parts.push(text || (fileText ? "Изучи приложенный файл." : ""));
  if (fileText) parts.push(fileBlock(fileText, fileName));
  return parts.join("\n\n");
}

export function formatTicketMarkdown({ topic, details, parentTitle, sessionId }) {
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

