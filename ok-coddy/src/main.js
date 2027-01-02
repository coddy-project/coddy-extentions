import { createApiClient } from "./api.js";
import { createMiniChat } from "./ui.js";
import { createChatStore } from "./uiStore.js";
import { el } from "./formatDom.js";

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

export async function activate(coddy) {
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
