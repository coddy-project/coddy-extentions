import {
  MAX_TEXT_FILE_CHARS,
  buildBtwInput,
  buildSubchatPrompt,
  extractMessageText,
  stripParentContextBlock,
  formatTicketMarkdown,
} from "./core.js";
import { mountDuckStage } from "./duck.js";
import { el, button, appendRichText, copyToClipboard } from "./formatDom.js";
import {
  TICKET_SYSTEM_PROMPT, buildTicketUserPrompt, captureScreenshotToFile,
  collectDiagnostics, collectDocsExcerpts, getPlatformHints, isDisplayCaptureSupported, readClipboardImageToFile,
} from "./ticketDiag.js";

const PROFILES = new Set(["agent", "plan", "ask"]);

function modeOfTheme(theme) {
  const raw = typeof theme === "string" ? theme : theme?.mode;
  return raw === "light" ? "light" : "dark";
}

function nonProfile(id) {
  return Boolean(id) && !PROFILES.has(String(id));
}

export function shortTitle(text) {
  const clean = String(text || "вопрос").replace(/\s+/g, " ").trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

export function parseMiniInput(raw) {
  const text = String(raw || "").trim();
  const slash = /^\/(btw|subchat|clear)(?:\s+([\s\S]*))?$/i.exec(text);
  if (!slash) return { action: "send", text };
  const cmd = slash[1].toLowerCase();
  const rest = String(slash[2] || "").trim();
  if (cmd === "clear") return { action: "clear", text: "" };
  return { action: "send", mode: cmd, text: rest };
}

export function createMiniChat(opts) {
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
