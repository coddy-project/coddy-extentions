export const TICKET_SYSTEM_PROMPT = [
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

export function parseLocalDocLinks(markdown, limit = 16) {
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

export function rankDocCandidates(candidates, question, maxCount = 4) {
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

export function buildTicketUserPrompt({ question, exchanges = [], diagnosticsText, docsText, filesInfo = [], sessionInfo }) {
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

export function formatDiagnosticsBlock(data) {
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

export async function collectDiagnostics(coddy, originKey, localMode) {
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

export async function collectDocsExcerpts(cwd, question) {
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

export function screenshotFileName(prefix = "screenshot") {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `${prefix}-${stamp}.png`;
}

export function dataUrlToFile(dataUrl, name = "screenshot.png") {
  const comma = dataUrl.indexOf(",");
  const mime = (dataUrl.slice(0, comma).match(/data:([^;]+)/) || [, "image/png"])[1];
  const bytes = Uint8Array.from(atob(dataUrl.slice(comma + 1)), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: mime });
}

export function isDisplayCaptureSupported(navigatorObj = globalThis.navigator) {
  return Boolean(navigatorObj?.mediaDevices && typeof navigatorObj.mediaDevices.getDisplayMedia === "function");
}

export async function readClipboardImageToFile(navigatorObj = globalThis.navigator) {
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

export async function captureScreenshotToFile(opts = {}) {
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

export function detectPlatformKind(navigatorObj = globalThis.navigator) {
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

export function getPlatformHints(navigatorObj = globalThis.navigator) {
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
