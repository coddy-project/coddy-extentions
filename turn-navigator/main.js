/* Turn navigator extension: a turn outline and a proportional turn rail
   beside the transcript, driven by the session's own history. Prefix `tn-`
   keeps clear of host classes; colours come from host theme tokens. */

const PAGE_LIMIT = 1000;
const MAX_PAGES = 5;
const LANDING_GAP = 12;
const FLASH_MS = 1200;
const MAX_EARLIER_STEPS = 1000;
const MAX_EARLIER_MS = 25000;
const TRANSCRIPT_BOTTOM_BAND_PX = 80;
const RAIL_WIDTH = 32;
const RAIL_CHROME_HEIGHT = 36;
const RAIL_MIN_TRACK = 96;
const RAIL_BASE_TRACK = 64;
const RAIL_PER_TURN = 16;
const RAIL_MAX_TRACK = 360;
const RAIL_MIN_PITCH = 9;

const GLYPHS = {
  question: "?",
  permission: "!",
  plan: "≡",
  goal: "◎",
};

const MARK_PRIORITY = ["question", "permission", "plan", "goal"];

const MESSAGES = {
  en: {
    title: "Turns",
    openHint: "Turns (Alt+↑ / Alt+↓)",
    close: "Close turns",
    countLabel: "Turns in this chat",
    filterLabel: "Find a turn",
    filterPlaceholder: "Find a turn…",
    empty: "Nothing found",
    loading: "Loading turns…",
    loadError: "Could not load turns.",
    retry: "Retry",
    truncated: "Showing the most recent turns only.",
    attachmentOnly: "Message with attachments",
    goalTurn: "Goal turn",
    turn: "Turn",
    landed: "Turn {n} of {total}. {preview}",
    groupRange: "Turns {from}–{to} of {total}",
    jumpFailed: "Could not open that turn.",
    "mark.question": "question",
    "mark.permission": "permission request",
    "mark.plan": "plan",
    "mark.goal": "goal turn",
  },
  ru: {
    title: "Ходы",
    openHint: "Ходы (Alt+↑ / Alt+↓)",
    close: "Закрыть ходы",
    countLabel: "Ходов в этом чате",
    filterLabel: "Найти ход",
    filterPlaceholder: "Найти ход…",
    empty: "Ничего не нашлось",
    loading: "Загружаю ходы…",
    loadError: "Не удалось загрузить ходы.",
    retry: "Повторить",
    truncated: "Показаны только последние ходы.",
    attachmentOnly: "Сообщение с вложениями",
    goalTurn: "Ход цели",
    turn: "Ход",
    landed: "Ход {n} из {total}. {preview}",
    groupRange: "Ходы {from}–{to} из {total}",
    jumpFailed: "Не удалось открыть этот ход.",
    "mark.question": "вопрос",
    "mark.permission": "запрос разрешения",
    "mark.plan": "план",
    "mark.goal": "ход цели",
  },
};

/* ---------- pure helpers (exported for test/examples.test.ts) ---------- */

/** Flattens the attachment markup a prompt carries and clips the line. */
export function previewFromText(text, maxLength = 96) {
  const flat = String(text ?? "")
    .replace(/<coddy_attachment\b[^>]*>[\s\S]*?<\/coddy_attachment>/gi, " ")
    .replace(/<coddy_attachment\b[^>]*\/>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return "";
  const limit = Math.max(4, Number(maxLength) || 96);
  if (flat.length <= limit) return flat;
  return flat.slice(0, limit - 1).trimEnd() + "…";
}

/** Reads the page window of GET /coddy/sessions/{id}/messages. A server
 *  without paged reads answers the whole history and sends no window. */
export function windowFromRaw(raw, messageCount = 0) {
  const count = Math.max(0, Number(messageCount) || 0);
  if (!raw || typeof raw !== "object") {
    return { offset: 0, total: count, turnsBefore: 0, userRowsBefore: 0 };
  }
  const offset =
    Number.isInteger(raw.offset) && raw.offset >= 0 ? raw.offset : 0;
  const total =
    Number.isInteger(raw.total) && raw.total >= offset + count
      ? raw.total
      : offset + count;
  return {
    offset,
    total,
    turnsBefore:
      Number.isInteger(raw.turnsBefore) && raw.turnsBefore >= 0
        ? raw.turnsBefore
        : 0,
    userRowsBefore:
      Number.isInteger(raw.userRowsBefore) && raw.userRowsBefore >= 0
        ? raw.userRowsBefore
        : 0,
  };
}

/** How many tasks a background wake message carries; zero means a prompt. */
export function wakeTaskCount(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") {
    if (Array.isArray(value.tasks)) return value.tasks.length;
    return Object.keys(value).length ? 1 : 0;
  }
  return 0;
}

/** The preview of a goal turn: the goal's own title when it has one. */
export function goalPreviewText(message) {
  const goal = message && message.goal_turn;
  if (goal && typeof goal === "object" && !Array.isArray(goal)) {
    for (const key of ["objective", "goal", "title", "text", "name"]) {
      if (typeof goal[key] === "string" && goal[key].trim())
        return previewFromText(goal[key]);
    }
  }
  return previewFromText(message && (message.content ?? message.text ?? ""));
}

/** "HH:MM" in local time from an ISO stamp, or "" when it cannot be read. */
export function clockOf(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return h + ":" + m;
}

/** Maps the rows of one page to the visible turn openers. The numbering is the
 *  host's own: turnsBefore counts the openers before the page, wake turns
 *  advance the count but get no row, and a prompt gets `u_<turn>`. */
export function turnsFromPage(messages, window) {
  const list = Array.isArray(messages) ? messages : [];
  const win = window && typeof window === "object" ? window : { offset: 0 };
  let turn = Number.isFinite(win.turnsBefore) ? win.turnsBefore : 0;
  let open = null;
  const out = [];
  list.forEach((message, index) => {
    if (!message || typeof message !== "object") return;
    const role = String(message.role || "").trim();
    if (role === "user") {
      if (message.compaction_summary === true) return;
      turn += 1;
      open = null;
      if (wakeTaskCount(message.background_wake) > 0) return;
      const createdAt = message.created_at ?? message.createdAt;
      const messageIndex = (Number(win.offset) || 0) + index;
      const goal = message.goal_turn;
      const isGoal =
        !!goal &&
        typeof goal === "object" &&
        !Array.isArray(goal) &&
        typeof goal.kind === "string" &&
        goal.kind.trim() !== "";
      open = {
        turn,
        kind: isGoal ? "goal" : "user",
        rowId: (isGoal ? "goal_" : "u_") + turn,
        messageIndex,
        preview: isGoal
          ? goalPreviewText(message)
          : previewFromText(message.content ?? message.text ?? ""),
        time: clockOf(createdAt),
        marks: [],
      };
      out.push(open);
      return;
    }
    if (open && role === "assistant") {
      const plan = message.plan_document;
      if (
        plan &&
        typeof plan === "object" &&
        !Array.isArray(plan) &&
        typeof plan.slug === "string" &&
        plan.slug.trim() !== ""
      ) {
        if (!open.marks.includes("plan")) open.marks.push("plan");
      }
    }
  });
  return out;
}

/** Merges turn entries of several pages (newest or oldest first), sorted by
 *  the host turn number and deduplicated so overlapping reads stay one turn. */
export function mergeTurnPages(pages) {
  const seen = new Set();
  const out = [];
  for (const page of Array.isArray(pages) ? pages : []) {
    if (!page) continue;
    for (const entry of turnsFromPage(page.messages, page.window)) {
      if (seen.has(entry.turn)) continue;
      seen.add(entry.turn);
      out.push(entry);
    }
  }
  out.sort((a, b) => a.turn - b.turn);
  return out;
}

/** Vertical fractions for the rail: a prompt's absolute message index over the
 *  history length, so ticks reflect the turn's place in the transcript. */
export function railFractions(turns, totalMessages) {
  const total = Math.max(1, Number(totalMessages) || 0);
  const list = Array.isArray(turns) ? turns : [];
  return list.map((entry, index) => {
    const raw = Number.isFinite(entry && entry.messageIndex)
      ? entry.messageIndex
      : index;
    return Math.min(1, Math.max(0, raw / total));
  });
}

/** Non-overlapping hit cells and visual centres of the rail ticks. */
export function tickCells(fractions, trackHeight) {
  const height = Math.max(1, Number(trackHeight) || 0);
  const pad = Math.min(10, height / 4);
  const list = Array.isArray(fractions) ? fractions : [];
  const centers = list.map((value) => {
    const f = Math.min(1, Math.max(0, Number(value) || 0));
    return Math.min(height, Math.max(0, pad + f * (height - 2 * pad)));
  });
  return centers.map((center, index) => {
    const top = index === 0 ? 0 : (centers[index - 1] + center) / 2;
    const bottom =
      index === centers.length - 1 ? height : (center + centers[index + 1]) / 2;
    return { center, top, height: Math.max(1, bottom - top) };
  });
}

/** Groups turns into rail ticks that fit the track: one tick per turn while
 *  every hit cell keeps at least RAIL_MIN_PITCH, and contiguous ranges of
 *  turns once a chat has hundreds, so dense rails stay readable and each
 *  tick still owns a usable hit cell. */
export function railTickGroups(turns, totalMessages, trackHeight) {
  const list = Array.isArray(turns) ? turns : [];
  if (!list.length) return [];
  const fractions = railFractions(list, totalMessages);
  const height = Math.max(1, Number(trackHeight) || 0);
  const maxGroups = Math.max(1, Math.floor(height / RAIL_MIN_PITCH));
  const groupCount = Math.max(1, Math.min(list.length, maxGroups));
  const groups = [];
  for (let g = 0; g < groupCount; g++) {
    const start = Math.floor((g * list.length) / groupCount);
    const end = Math.floor(((g + 1) * list.length) / groupCount);
    if (end <= start) continue;
    groups.push({
      start,
      end,
      count: end - start,
      fraction: (fractions[start] + fractions[end - 1]) / 2,
    });
  }
  return groups;
}

/** Compact rail track height: grows with the turn count so a short chat gets
 *  a small panel, caps so a long one never spans the whole viewport, and
 *  shrinks to the room left between the header and the composer. */
export function railTrackHeight(turnCount, availableHeight) {
  const count = Math.max(0, Math.floor(Number(turnCount) || 0));
  const preferred = Math.min(
    RAIL_MAX_TRACK,
    Math.max(RAIL_MIN_TRACK, RAIL_BASE_TRACK + count * RAIL_PER_TURN),
  );
  const available = Number.isFinite(Number(availableHeight))
    ? Number(availableHeight)
    : preferred + RAIL_CHROME_HEIGHT;
  const room = Math.max(80, available - RAIL_CHROME_HEIGHT);
  return Math.round(Math.min(preferred, room));
}

/** The direction of an Alt+Arrow key, or null for any other combination. */
export function hotkeyDirection(event) {
  if (!event) return null;
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return null;
  if (event.isComposing || event.keyCode === 229) return null;
  if (event.code === "ArrowUp") return "prev";
  if (event.code === "ArrowDown") return "next";
  return null;
}

/** The turn ordinal a host transcript row belongs to, when its id carries one. */
export function parseRowTurn(rowId) {
  const id = String(rowId || "");
  let match = /^(?:u|goal|wake)_(\d+)$/.exec(id);
  if (match) return Number(match[1]);
  match = /^as_(\d+)(?:_|$)/.exec(id);
  if (match) return Number(match[1]);
  match = /^th_(\d+)_/.exec(id);
  if (match) return Number(match[1]);
  return null;
}

/* ---------- the extension ---------- */

export function activate(coddy) {
  coddy.i18n.registerMessages("en", MESSAGES.en);
  coddy.i18n.registerMessages("ru", MESSAGES.ru);
  const t = (key, vars) => coddy.i18n.t(key, vars);
  const doc = document;
  const win = window;
  const mount = doc.body || doc.documentElement;
  const lifetime = new AbortController();
  const cleanupList = [];
  const on = (target, type, listener, options) => {
    const opts = typeof options === "boolean" ? { capture: options } : options || {};
    target.addEventListener(type, listener, {
      ...opts,
      signal: lifetime.signal,
    });
  };

  const state = {
    sessionId: null,
    outline: null,
    loading: false,
    error: null,
    currentEntry: null,
    forcedEntry: null,
    activeRowId: null,
    filter: "",
    menuOpen: false,
    jumpSeq: 0,
    flashTimer: null,
    geoKey: "",
    turnFractions: [],
    pendingSig: null,
    stepping: false,
    pendingStep: null,
    stepToken: 0,
    disposed: false,
    refreshQueued: false,
    navGeneration: 0,
    tabindexRows: new Map(),
    ticker: null,
    framePending: false,
    loadedAt: 0,
  };

  let outlineRowEls = new Map();
  let railTickEls = [];
  let railGroups = [];
  let railGroupKey = "";
  let outlineToken = 0;
  let announceTimer = null;

  function node(tag, className, text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function nextFrame() {
    return new Promise((resolve) => {
      const raf =
        typeof win.requestAnimationFrame === "function"
          ? win.requestAnimationFrame.bind(win)
          : (fn) => setTimeout(fn, 16);
      raf(() => resolve());
    });
  }

  /* ---- DOM: header toggle, popover, rail, tooltip, live region ---- */

  const toggle = node("button", "tn-toggle");
  toggle.type = "button";
  toggle.id = "tn-toggle";
  toggle.setAttribute("aria-haspopup", "dialog");
  toggle.setAttribute("aria-expanded", "false");
  toggle.dataset.testid = "turnnav-toggle";
  toggle.innerHTML =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h7"/></svg>';
  toggle.hidden = true;

  const scrim = node("div", "tn-scrim");
  scrim.hidden = true;
  scrim.dataset.testid = "turnnav-scrim";
  scrim.setAttribute("aria-hidden", "true");

  const menu = node("div", "tn-menu");
  menu.hidden = true;
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-modal", "true");
  menu.dataset.testid = "turnnav-menu";

  const menuHead = node("div", "tn-menu-head");
  const menuTitle = node("h2", "tn-menu-title");
  menuTitle.id = "tn-menu-title";
  menu.setAttribute("aria-labelledby", "tn-menu-title");
  const menuCount = node("span", "tn-menu-count");
  const closeBtn = node("button", "tn-close", "×");
  closeBtn.type = "button";
  menuHead.append(menuTitle, menuCount, closeBtn);

  const filterWrap = node("div", "tn-filter-wrap");
  const filterInput = doc.createElement("input");
  filterInput.type = "text";
  filterInput.className = "tn-filter";
  filterInput.id = "tn-filter";
  filterInput.setAttribute("role", "combobox");
  filterInput.setAttribute("aria-controls", "tn-list");
  filterInput.setAttribute("aria-expanded", "false");
  filterInput.setAttribute("aria-autocomplete", "list");
  filterInput.autocomplete = "off";
  filterInput.spellcheck = false;
  filterWrap.append(filterInput);

  const list = node("div", "tn-list");
  list.id = "tn-list";
  list.setAttribute("role", "listbox");
  list.tabIndex = 0;

  const emptyEl = node("p", "tn-empty");
  emptyEl.hidden = true;

  const noteEl = node("div", "tn-note");
  noteEl.hidden = true;
  const noteText = node("span");
  const retryBtn = node("button", "tn-link", "");
  retryBtn.type = "button";
  retryBtn.hidden = true;
  noteEl.append(noteText, retryBtn);

  menu.append(menuHead, filterWrap, list, emptyEl, noteEl);

  const railRoot = node("div", "tn-rail");
  railRoot.id = "tn-rail";
  railRoot.hidden = true;
  railRoot.dataset.testid = "turnnav-rail";
  railRoot.setAttribute("aria-hidden", "true");
  const railChip = node("div", "tn-chip");
  railChip.textContent = "";
  railChip.setAttribute("aria-hidden", "true");
  const railTrack = node("div", "tn-track");
  railRoot.append(railChip, railTrack);

  const railTip = node("div", "tn-tip");
  railTip.id = "tn-tip";
  railTip.hidden = true;
  railTip.setAttribute("role", "tooltip");

  const live = node("div", "tn-live");
  live.id = "tn-live";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");

  mount.append(scrim, menu, railRoot, railTip, live);
  cleanupList.push(() => {
    scrim.remove();
    menu.remove();
    railRoot.remove();
    railTip.remove();
    live.remove();
    toggle.remove();
  });

  /* ---- labels ---- */

  function applyStaticTexts() {
    menuTitle.textContent = t("title");
    closeBtn.setAttribute("aria-label", t("close"));
    closeBtn.title = t("close");
    filterInput.setAttribute("aria-label", t("filterLabel"));
    filterInput.placeholder = t("filterPlaceholder");
    list.setAttribute("aria-label", t("title"));
    retryBtn.textContent = t("retry");
    emptyEl.textContent = t("empty");
    updateToggle();
  }

  function updateToggle() {
    toggle.hidden = !state.sessionId;
    const hint = t("openHint");
    toggle.setAttribute("aria-label", hint);
    toggle.title = hint;
    toggle.setAttribute("aria-expanded", state.menuOpen ? "true" : "false");
  }

  /* ---- host surface queries ---- */

  function currentSessionId() {
    try {
      const id = coddy.sessions && coddy.sessions.current
        ? coddy.sessions.current()
        : null;
      if (typeof id === "string" && id) return id;
    } catch {
      /* fall through to the address */
    }
    const hash = win.location && win.location.hash ? win.location.hash : "";
    const match = /^#\/s\/([^/?#]+)/.exec(hash);
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  }

  function messagesInner() {
    return doc.querySelector(".messages-inner");
  }

  function chatScrollEl() {
    return (
      doc.querySelector("#messages.chat-scroll") ||
      doc.querySelector(".chat-scroll")
    );
  }

  function getScroller() {
    const el = chatScrollEl();
    if (!el) return null;
    let overflow = "";
    try {
      overflow = win.getComputedStyle(el).overflowY;
    } catch {
      overflow = "";
    }
    if (
      (overflow === "auto" || overflow === "scroll" || overflow === "overlay") &&
      el.scrollHeight > el.clientHeight + 1
    ) {
      return el;
    }
    return null;
  }

  function scrollInfo() {
    const el = getScroller();
    if (el) {
      return {
        el,
        top: el.scrollTop,
        max: Math.max(0, el.scrollHeight - el.clientHeight),
      };
    }
    const docEl = doc.scrollingElement || doc.documentElement;
    return {
      el: null,
      top: win.scrollY || docEl.scrollTop || 0,
      max: Math.max(0, (docEl.scrollHeight || 0) - win.innerHeight),
    };
  }

  function headerBottomY() {
    const column = doc.querySelector(".chat-title-column");
    if (column) {
      const r = column.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0 && r.top < win.innerHeight)
        return r.bottom;
    }
    const head = doc.querySelector(".chat-scroll-sticky-head");
    if (head) {
      const r = head.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0 && r.top < win.innerHeight)
        return r.bottom;
    }
    const sc = chatScrollEl();
    if (sc) {
      const r = sc.getBoundingClientRect();
      if (r.height > 0) return Math.max(0, r.top);
    }
    return 0;
  }

  function readingAnchorY() {
    return headerBottomY() + LANDING_GAP;
  }

  function findRow(rowId) {
    const list = messagesInner();
    if (!list) return null;
    for (const row of list.querySelectorAll("[data-row-id]")) {
      if (row.getAttribute("data-row-id") === rowId) return row;
    }
    return null;
  }

  function rowCount() {
    const list = messagesInner();
    return list ? list.querySelectorAll("[data-row-id]").length : 0;
  }

  function rowSignature() {
    const list = messagesInner();
    if (!list) return "0::";
    const rows = list.querySelectorAll("[data-row-id]");
    if (!rows.length) return "0::";
    return (
      rows.length +
      ":" +
      (rows[0].getAttribute("data-row-id") || "") +
      ":" +
      (rows[rows.length - 1].getAttribute("data-row-id") || "")
    );
  }

  /* ---- outline data ---- */

  async function fetchOutline(sessionId, signal) {
    const pages = [];
    let before = null;
    let truncated = false;
    let totalMessages = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams();
      params.set("limit", String(PAGE_LIMIT));
      if (before !== null) params.set("before", String(before));
      const response = await fetch(
        "/coddy/sessions/" + encodeURIComponent(sessionId) +
          "/messages?" + params.toString(),
        {
          signal,
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        },
      );
      if (!response.ok) throw new Error("HTTP " + response.status);
      const body = await response.json();
      const messages = Array.isArray(body && body.messages)
        ? body.messages
        : [];
      const pageWindow = windowFromRaw(body && body.window, messages.length);
      pages.push({ messages, window: pageWindow });
      totalMessages = Math.max(totalMessages, pageWindow.total);
      if (!messages.length || pageWindow.offset <= 0) break;
      if (before !== null && pageWindow.offset >= before) {
        truncated = true;
        break;
      }
      before = pageWindow.offset;
      if (page === MAX_PAGES - 1) truncated = true;
    }
    const turns = mergeTurnPages(pages);
    const last = turns.length ? turns[turns.length - 1].messageIndex + 1 : 0;
    return {
      turns,
      totalMessages: Math.max(totalMessages, last),
      truncated,
    };
  }

  async function refreshOutline() {
    const sid = state.sessionId;
    if (!sid || state.disposed) return;
    if (state.loading) {
      state.refreshQueued = true;
      return;
    }
    const token = ++outlineToken;
    state.loading = true;
    state.error = null;
    if (state.menuOpen) renderMenuList();
    try {
      const result = await fetchOutline(sid, lifetime.signal);
      if (token !== outlineToken || state.sessionId !== sid || state.disposed)
        return;
      state.outline = result;
      state.error = null;
      state.loadedAt = Date.now();
      state.geoKey = "";
      if (state.currentEntry) {
        state.currentEntry =
          result.turns.find((e) => e.rowId === state.currentEntry.rowId) ||
          null;
      }
      if (state.forcedEntry) {
        state.forcedEntry =
          result.turns.find((e) => e.rowId === state.forcedEntry.rowId) ||
          null;
      }
      renderRail();
      if (state.menuOpen) {
        renderMenuList();
        positionMenu();
        const active = state.activeRowId || (state.currentEntry && state.currentEntry.rowId);
        setActive(active, { scroll: false });
      }
      syncRailGeometry();
      updateCurrentTurn(true);
    } catch (error) {
      if (token !== outlineToken || state.sessionId !== sid || state.disposed)
        return;
      if (error && error.name === "AbortError") return;
      state.error = error instanceof Error ? error.message : String(error);
      if (state.menuOpen) renderMenuList();
      syncRailGeometry();
    } finally {
      if (token === outlineToken && !state.disposed) {
        state.loading = false;
        const queued = state.refreshQueued;
        state.refreshQueued = false;
        if (queued && state.sessionId) {
          queueMicrotask(() => {
            if (!state.disposed) {
              void refreshOutline().catch((error) => {
                console.error("turn-navigator:", error);
              });
            }
          });
        }
      }
    }
  }

  function turnsList() {
    return state.outline && Array.isArray(state.outline.turns)
      ? state.outline.turns
      : [];
  }

  function displayPreview(entry) {
    if (entry.preview) return entry.preview;
    return entry.kind === "goal" ? t("goalTurn") : t("attachmentOnly");
  }

  function markWord(kind) {
    return t("mark." + kind);
  }

  function pendingKind() {
    try {
      const status =
        coddy.chat && typeof coddy.chat.status === "function"
          ? coddy.chat.status()
          : null;
      if (!status || status.sessionId !== state.sessionId) return null;
      if (status.questionPending) return "question";
      if (status.permissionPending) return "permission";
    } catch {
      /* a host without chat status simply has no pending mark */
    }
    return null;
  }

  function marksFor(entry, index) {
    const marks = [];
    if (entry.kind === "goal") marks.push("goal");
    for (const mark of entry.marks || []) {
      if (!marks.includes(mark)) marks.push(mark);
    }
    if (index === turnsList().length - 1) {
      const pending = pendingKind();
      if (pending && !marks.includes(pending)) marks.push(pending);
    }
    return marks;
  }

  function primaryMark(marks) {
    for (const kind of MARK_PRIORITY) {
      if (marks.includes(kind)) return kind;
    }
    return null;
  }

  /* ---- current turn from the rendered transcript ---- */

  function renderedTurnRange() {
    const list = messagesInner();
    if (!list) return { min: null, max: null };
    let min = null;
    let max = null;
    for (const row of list.querySelectorAll("[data-row-id]")) {
      const turn = parseRowTurn(row.getAttribute("data-row-id"));
      if (turn === null) continue;
      if (min === null || turn < min) min = turn;
      if (max === null || turn > max) max = turn;
    }
    return { min, max };
  }

  function readingTurnOrdinal() {
    const list = messagesInner();
    if (!list) return null;
    const anchor = readingAnchorY();
    const rows = Array.from(list.querySelectorAll("[data-row-id]"));
    let turn = null;
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (rect.top > anchor + 1) break;
      const parsed = parseRowTurn(row.getAttribute("data-row-id"));
      if (parsed !== null) turn = parsed;
    }
    if (turn !== null) return turn;
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= anchor) continue;
      const parsed = parseRowTurn(row.getAttribute("data-row-id"));
      if (parsed !== null) return parsed;
    }
    return null;
  }

  function computeCurrentEntry() {
    const turns = turnsList();
    if (!turns.length) return null;
    const info = scrollInfo();
    if (info.top >= info.max - TRANSCRIPT_BOTTOM_BAND_PX) {
      return turns[turns.length - 1];
    }
    const ordinal = readingTurnOrdinal();
    if (ordinal === null) return null;
    let best = null;
    for (const entry of turns) {
      if (entry.turn <= ordinal) best = entry;
      else break;
    }
    return best;
  }

  function updateCurrentTurn(force = false) {
    const turns = turnsList();
    if (!state.sessionId || !turns.length) {
      state.currentEntry = null;
      return;
    }
    const entry = state.forcedEntry || computeCurrentEntry();
    if (!entry) return;
    const changed =
      !state.currentEntry || state.currentEntry.rowId !== entry.rowId;
    state.currentEntry = entry;
    if (!changed && !force) return;
    const index = turns.findIndex((e) => e.rowId === entry.rowId);
    railChip.textContent =
      (index >= 0 ? index + 1 : "—") + " / " + turns.length;
    const currentGroup =
      index >= 0
        ? railGroups.findIndex(
            (group) => index >= group.start && index < group.end,
          )
        : -1;
    railTickEls.forEach((btn, i) => {
      btn.classList.toggle("is-current", i === currentGroup);
    });
    outlineRowEls.forEach((row, rowId) => {
      const current = rowId === entry.rowId;
      row.classList.toggle("is-current", current);
      if (current) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    });
  }

  /* ---- outline menu ---- */

  function visibleTurns() {
    const q = state.filter.trim().toLowerCase();
    const turns = turnsList();
    if (!q) return turns;
    return turns.filter((entry) =>
      displayPreview(entry).toLowerCase().includes(q),
    );
  }

  function scrollRowIntoView(row, mode) {
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (mode === "center") {
      const target =
        list.scrollTop +
        (rowRect.top - listRect.top) -
        (list.clientHeight - rowRect.height) / 2;
      const max = Math.max(0, list.scrollHeight - list.clientHeight);
      list.scrollTop = clamp(target, 0, max);
    } else if (rowRect.top < listRect.top + 4) {
      list.scrollTop -= listRect.top + 4 - rowRect.top;
    } else if (rowRect.bottom > listRect.bottom - 4) {
      list.scrollTop += rowRect.bottom - listRect.bottom + 4;
    }
  }

  function setActive(rowId, opts) {
    opts = opts || {};
    const visible = visibleTurns();
    if (!rowId || !visible.some((e) => e.rowId === rowId)) {
      const current = state.currentEntry
        ? visible.find((e) => e.rowId === state.currentEntry.rowId)
        : null;
      rowId = current
        ? current.rowId
        : visible.length
          ? visible[0].rowId
          : null;
    }
    state.activeRowId = rowId;
    outlineRowEls.forEach((row, id) => {
      const on = id === rowId;
      row.classList.toggle("is-active", on);
      row.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (!rowId) {
      list.removeAttribute("aria-activedescendant");
      filterInput.removeAttribute("aria-activedescendant");
      return;
    }
    const row = outlineRowEls.get(rowId);
    if (!row) return;
    syncActiveDescendant();
    if (opts.scroll) scrollRowIntoView(row, opts.center ? "center" : "nearest");
  }

  function syncActiveDescendant() {
    const row = state.activeRowId ? outlineRowEls.get(state.activeRowId) : null;
    const id = row ? row.id : null;
    const onList = doc.activeElement === list;
    const onFilter = doc.activeElement === filterInput && !filterWrap.hidden;
    if (id && onList) list.setAttribute("aria-activedescendant", id);
    else list.removeAttribute("aria-activedescendant");
    if (id && onFilter) filterInput.setAttribute("aria-activedescendant", id);
    else filterInput.removeAttribute("aria-activedescendant");
  }

  function renderMenuList() {
    list.textContent = "";
    outlineRowEls = new Map();
    const turns = turnsList();
    const visible = visibleTurns();
    const ids = new Map();
    visible.forEach((entry) => {
      const index = turns.indexOf(entry);
      const marks = marksFor(entry, index);
      const row = doc.createElement("button");
      row.type = "button";
      row.id = "tn-opt-" + entry.rowId.replace(/[^a-z0-9_-]/gi, "_");
      row.className = "tn-row";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      row.dataset.rowId = entry.rowId;
      row.dataset.turn = String(entry.turn);
      if (state.currentEntry && state.currentEntry.rowId === entry.rowId) {
        row.classList.add("is-current");
        row.setAttribute("aria-current", "true");
      }
      const titleBits = [];
      if (marks.length) titleBits.push(marks.map(markWord).join(", "));
      row.title =
        displayPreview(entry) + (titleBits.length ? " · " + titleBits.join(" · ") : "");
      row.append(
        node("span", "tn-num", String(index + 1)),
        node("span", "tn-preview", displayPreview(entry)),
      );
      marks.forEach((kind) => {
        const badge = node("span", "tn-mark mark-" + kind, GLYPHS[kind] || "•");
        badge.setAttribute("role", "img");
        badge.setAttribute("aria-label", markWord(kind));
        badge.title = markWord(kind);
        row.append(badge);
      });
      if (entry.time) row.append(node("span", "tn-time", entry.time));
      row.addEventListener("click", () => chooseTurn(entry));
      row.addEventListener("pointerenter", () => {
        setActive(entry.rowId, { scroll: false });
      });
      list.append(row);
      outlineRowEls.set(entry.rowId, row);
      ids.set(entry.rowId, row.id);
    });

    const count = turns.length;
    menuCount.textContent = count ? String(count) : "";
    menuCount.setAttribute(
      "aria-label",
      count ? t("countLabel") + ": " + count : "",
    );
    filterWrap.hidden = !(count > 8);
    filterInput.setAttribute("aria-expanded", filterWrap.hidden ? "false" : "true");

    if (!state.outline) {
      if (state.error) {
        emptyEl.hidden = true;
        noteEl.hidden = false;
        noteText.textContent = t("loadError");
        retryBtn.hidden = false;
      } else {
        emptyEl.hidden = false;
        emptyEl.textContent = state.loading ? t("loading") : t("empty");
        noteEl.hidden = true;
        retryBtn.hidden = true;
      }
    } else {
      emptyEl.hidden = visible.length > 0;
      emptyEl.textContent = t("empty");
      const showNote = state.outline.truncated || !!state.error;
      noteEl.hidden = !showNote;
      noteText.textContent = state.error
        ? t("loadError")
        : state.outline.truncated
          ? t("truncated")
          : "";
      retryBtn.hidden = !state.error;
    }

    if (
      state.activeRowId &&
      !visible.some((e) => e.rowId === state.activeRowId)
    ) {
      state.activeRowId = null;
    }
    if (state.activeRowId) {
      const activeRow = outlineRowEls.get(state.activeRowId);
      if (activeRow) {
        activeRow.classList.add("is-active");
        activeRow.setAttribute("aria-selected", "true");
      }
    }
    syncActiveDescendant();
  }

  function moveActive(direction) {
    const visible = visibleTurns();
    if (!visible.length) return;
    const index = visible.findIndex((e) => e.rowId === state.activeRowId);
    const next =
      index === -1
        ? direction > 0
          ? visible[0]
          : visible[visible.length - 1]
        : visible[(index + direction + visible.length) % visible.length];
    setActive(next.rowId, { scroll: true });
  }

  function applyFilter() {
    state.filter = filterInput.value;
    state.activeRowId = null;
    renderMenuList();
    setActive(null, { scroll: true });
  }

  function chooseActive() {
    if (!state.activeRowId) return;
    const visible = visibleTurns();
    const entry = visible.find((e) => e.rowId === state.activeRowId);
    if (entry) chooseTurn(entry);
  }

  function chooseTurn(entry) {
    closeOutline({ returnFocus: false });
    runJump(entry);
  }

  function reportAsyncError(error) {
    console.error("turn-navigator:", error);
    live.textContent = t("jumpFailed");
    state.stepping = false;
    state.pendingStep = null;
  }

  function runJump(entry) {
    void jumpToTurn(entry).catch(reportAsyncError);
  }

  function runStep(direction) {
    void stepTurn(direction).catch(reportAsyncError);
  }

  function runRefresh() {
    void refreshOutline().catch((error) => {
      console.error("turn-navigator:", error);
    });
  }

  function positionMenu() {
    if (menu.hidden) return;
    if (win.innerWidth <= 640) {
      menu.style.left = "";
      menu.style.top = "";
      menu.style.right = "";
      menu.style.width = "";
      return;
    }
    const rect = toggle.getBoundingClientRect();
    const width = Math.min(380, win.innerWidth - 16);
    let left = rect.right - width;
    left = clamp(left, 8, Math.max(8, win.innerWidth - width - 8));
    const top = clamp(rect.bottom + 8, 8, Math.max(8, win.innerHeight - 120));
    menu.style.width = width + "px";
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    menu.style.right = "auto";
  }

  function openOutline() {
    if (!state.sessionId) return;
    state.menuOpen = true;
    state.filter = "";
    state.activeRowId = null;
    filterInput.value = "";
    hideRailTip();
    scrim.hidden = false;
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    filterWrap.hidden = !(turnsList().length > 8);
    renderMenuList();
    positionMenu();
    setActive(state.currentEntry ? state.currentEntry.rowId : null, {
      scroll: true,
      center: true,
    });
    const focusEl = filterWrap.hidden ? list : filterInput;
    try {
      focusEl.focus({ preventScroll: true });
    } catch {
      /* an element in a hidden tab cannot take focus */
    }
    syncActiveDescendant();
    const age = Date.now() - state.loadedAt;
    if (!state.outline || age > 1500) runRefresh();
  }

  function closeOutline(opts) {
    opts = opts || {};
    if (!state.menuOpen) return;
    state.menuOpen = false;
    menu.hidden = true;
    scrim.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    list.textContent = "";
    outlineRowEls = new Map();
    state.activeRowId = null;
    list.removeAttribute("aria-activedescendant");
    filterInput.removeAttribute("aria-activedescendant");
    if (opts.returnFocus !== false && state.sessionId) {
      try {
        toggle.focus({ preventScroll: true });
      } catch {
        /* the header may have gone with the chat */
      }
    }
  }

  /* ---- rail ---- */

  function renderRail() {
    const turns = turnsList();
    railTrack.textContent = "";
    railTickEls = [];
    railGroups = [];
    railGroupKey = "";
    hideRailTip();
    if (!state.outline || !turns.length) {
      state.turnFractions = [];
      state.geoKey = "";
      syncRailGeometry();
      return;
    }
    state.turnFractions = railFractions(turns, state.outline.totalMessages);
    state.geoKey = "";
    syncRailGeometry();
    updateCurrentTurn(true);
  }

  function railGroupMarks(group, turns) {
    const marks = [];
    for (let i = group.start; i < group.end; i++) {
      const entry = turns[i];
      if (!entry) continue;
      for (const mark of marksFor(entry, i)) {
        if (!marks.includes(mark)) marks.push(mark);
      }
    }
    return marks;
  }

  function buildRailTicks(groups, turns) {
    railTrack.textContent = "";
    railTickEls = [];
    groups.forEach((group, groupIndex) => {
      const first = turns[group.start];
      const last = turns[group.end - 1];
      const marks = railGroupMarks(group, turns);
      group.marks = marks;
      const primary = primaryMark(marks);
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className =
        "tn-tick" +
        (primary ? " has-mark mark-" + primary : "") +
        (group.count > 1 ? " is-grouped" : "");
      btn.tabIndex = -1;
      btn.dataset.rowId = first.rowId;
      btn.dataset.turn = String(first.turn);
      if (group.count > 1) {
        btn.dataset.turnEnd = String(last.turn);
        btn.dataset.testid = "turnnav-tick-" + first.turn + "-" + last.turn;
      } else {
        btn.dataset.testid = "turnnav-tick-" + first.turn;
      }
      const bar = node("span", "tn-tick-bar");
      bar.setAttribute("aria-hidden", "true");
      btn.append(bar);
      if (primary) {
        const dot = node("span", "tn-tick-dot");
        dot.setAttribute("aria-hidden", "true");
        btn.append(dot);
      }
      btn.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse") showRailTip(groupIndex, btn);
      });
      btn.addEventListener("pointerleave", hideRailTip);
      btn.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        hideRailTip();
        chooseTurn(first);
      });
      railTrack.append(btn);
      railTickEls.push(btn);
    });
  }

  function railGeometry() {
    if (!state.sessionId || !state.outline || !turnsList().length) return null;
    const inner = messagesInner();
    const sc = chatScrollEl();
    if (!inner || !sc) return null;
    const headerBottom = headerBottomY();
    const bottomEl = doc.querySelector(".chat-bottom");
    const bottomTop = bottomEl
      ? bottomEl.getBoundingClientRect().top
      : win.innerHeight;
    const scrolling = getScroller();
    const scrollbarWidth = scrolling
      ? Math.max(0, scrolling.offsetWidth - scrolling.clientWidth)
      : Math.max(
          0,
          win.innerWidth -
            (doc.documentElement ? doc.documentElement.clientWidth : win.innerWidth),
        );
    let top;
    let bottom;
    let right;
    if (scrolling) {
      const rect = scrolling.getBoundingClientRect();
      top = Math.max(rect.top, headerBottom) + 6;
      bottom = Math.min(rect.bottom, bottomTop) - 6;
      right = Math.max(6, win.innerWidth - rect.right + 8) + scrollbarWidth;
    } else {
      top = Math.max(headerBottom, 6) + 6;
      bottom = Math.min(bottomTop, win.innerHeight) - 6;
      right = 8 + scrollbarWidth;
    }
    const available = bottom - top;
    if (available < RAIL_CHROME_HEIGHT + 80) return null;
    const trackHeight = railTrackHeight(turnsList().length, available);
    const innerRight = inner.getBoundingClientRect().right;
    const availableRight = win.innerWidth - innerRight;
    return {
      top: Math.round(top),
      bottom: Math.round(bottom),
      right: Math.round(right),
      trackHeight,
      overlap: availableRight < right + RAIL_WIDTH + 8,
    };
  }

  function syncRailGeometry() {
    const geo = railGeometry();
    const sig = geo
      ? [
          geo.top,
          geo.bottom,
          geo.right,
          geo.trackHeight,
          geo.overlap ? 1 : 0,
          turnsList().length,
          win.innerHeight,
          win.innerWidth,
        ].join("|")
      : "hidden";
    if (sig === state.geoKey) return;
    state.geoKey = sig;
    hideRailTip();
    if (!geo) {
      if (!railRoot.hidden) railRoot.hidden = true;
      doc.documentElement.classList.remove("tn-overlap");
      return;
    }
    railRoot.hidden = false;
    railRoot.style.top = geo.top + "px";
    railRoot.style.right = geo.right + "px";
    railRoot.style.removeProperty("bottom");
    railRoot.style.setProperty("--tn-track-height", geo.trackHeight + "px");
    doc.documentElement.classList.toggle("tn-overlap", geo.overlap);
    positionRailTicks();
  }

  function positionRailTicks() {
    const turns = turnsList();
    const height = railTrack.clientHeight;
    if (!height || !turns.length) return;
    const total = state.outline ? state.outline.totalMessages : 0;
    const groups = railTickGroups(turns, total, height);
    const groupKey = [height, turns.length, total].join("|");
    if (groupKey !== railGroupKey) {
      railGroupKey = groupKey;
      railGroups = groups;
      buildRailTicks(groups, turns);
      updateCurrentTurn(true);
    }
    const cells = tickCells(
      groups.map((group) => group.fraction),
      height,
    );
    cells.forEach((cell, index) => {
      const btn = railTickEls[index];
      if (!btn) return;
      btn.style.top = cell.top + "px";
      btn.style.height = cell.height + "px";
      const bar = btn.querySelector(".tn-tick-bar");
      if (bar) bar.style.top = cell.center - cell.top + "px";
      const dot = btn.querySelector(".tn-tick-dot");
      if (dot) dot.style.top = cell.center - cell.top + "px";
    });
  }

  function showRailTip(groupIndex, btn) {
    if (state.menuOpen || railRoot.hidden) return;
    const turns = turnsList();
    const group = railGroups[groupIndex];
    if (!group || !turns.length) return;
    const first = turns[group.start];
    const marks = group.marks || railGroupMarks(group, turns);
    railTip.textContent = "";
    const headText =
      group.count === 1
        ? t("turn") + " " + (group.start + 1) + (first.time ? " · " + first.time : "")
        : t("groupRange", {
            from: group.start + 1,
            to: group.end,
            total: turns.length,
          });
    railTip.append(
      node("div", "tn-tip-head", headText),
      node("div", "tn-tip-prompt", displayPreview(first)),
    );
    if (marks.length) {
      railTip.append(
        node("div", "tn-tip-mark mark-" + marks[0], marks.map(markWord).join(", ")),
      );
    }
    railTip.hidden = false;
    const bar = btn.querySelector(".tn-tick-bar") || btn;
    const rect = bar.getBoundingClientRect();
    const railLeft = railRoot.getBoundingClientRect().left;
    const center = rect.top + rect.height / 2;
    const tipHeight = railTip.offsetHeight || 60;
    const top = clamp(
      center,
      tipHeight / 2 + 6,
      Math.max(tipHeight / 2 + 6, win.innerHeight - tipHeight / 2 - 6),
    );
    railTip.style.top = top + "px";
    railTip.style.right = Math.max(8, win.innerWidth - railLeft + 8) + "px";
  }

  function hideRailTip() {
    if (railTip.hidden) return;
    railTip.hidden = true;
    railTip.textContent = "";
  }

  /* ---- jumping and stepping ---- */

  function scrollBy(delta) {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) return;
    const info = scrollInfo();
    if (info.el) {
      info.el.scrollTop = clamp(info.top + delta, 0, info.max);
    } else {
      win.scrollBy(0, delta);
    }
  }

  function scrollToTopNow() {
    const info = scrollInfo();
    if (info.el) info.el.scrollTop = 0;
    else win.scrollTo(0, 0);
  }

  function scrollRowToLanding(row) {
    if (!row) return;
    const delta = row.getBoundingClientRect().top - readingAnchorY();
    scrollBy(delta);
  }

  function scrollToEnd() {
    const info = scrollInfo();
    if (info.el) info.el.scrollTop = info.max;
    else {
      const docEl = doc.scrollingElement || doc.documentElement;
      win.scrollTo(0, docEl.scrollHeight || 0);
    }
    scheduleTick();
  }

  function flashRow(row) {
    if (!row) return;
    doc.querySelectorAll(".tn-flash").forEach((el) => {
      el.classList.remove("tn-flash");
    });
    if (state.flashTimer !== null) clearTimeout(state.flashTimer);
    void row.offsetWidth;
    row.classList.add("tn-flash");
    state.flashTimer = setTimeout(() => {
      row.classList.remove("tn-flash");
      state.flashTimer = null;
    }, FLASH_MS + 100);
  }

  function announceTurn(entry) {
    const turns = turnsList();
    const index = turns.findIndex((e) => e.rowId === entry.rowId);
    const n = index >= 0 ? index + 1 : turns.length;
    const preview = displayPreview(entry);
    const snippet =
      preview.length > 60 ? preview.slice(0, 59).trimEnd() + "…" : preview;
    const message = t("landed", {
      n,
      total: turns.length,
      preview: snippet,
    });
    live.textContent = "";
    if (announceTimer !== null) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announceTimer = null;
      if (!state.disposed) live.textContent = message;
    }, 0);
  }

  function waitForChange(beforeRows, beforeState, seq, timeout, navGen) {
    return new Promise((resolve) => {
      const started = Date.now();
      const poll = () => {
        if (
          state.jumpSeq !== seq ||
          state.disposed ||
          state.navGeneration !== navGen
        ) {
          resolve(false);
          return;
        }
        if (Date.now() - started >= timeout) {
          resolve(false);
          return;
        }
        const control = doc.querySelector('[data-testid="transcript-earlier"]');
        const nowState = control
          ? control.getAttribute("data-state") || "none"
          : "none";
        if (rowSignature() !== beforeRows || nowState !== beforeState) {
          resolve(true);
          return;
        }
        setTimeout(poll, 16);
      };
      poll();
    });
  }

  async function revealRowForJump(entry, seq, navGen) {
    const rowId = entry.rowId;
    if (findRow(rowId)) return true;
    const stale = () =>
      state.jumpSeq !== seq ||
      state.disposed ||
      state.navGeneration !== navGen;
    const range = renderedTurnRange();
    const needsTail = range.max !== null && entry.turn > range.max;
    if (needsTail) {
      const bottomBtn = doc.querySelector(".chat-scroll-bottom");
      if (bottomBtn && !bottomBtn.inert) bottomBtn.click();
      else scrollToEnd();
      for (let frame = 0; frame < 8; frame++) {
        await nextFrame();
        if (stale()) return false;
        if (findRow(rowId)) return true;
      }
      return false;
    }
    // An older row: keep the viewport at the top while the window grows up, or
    // the host trims the newly added rows away once it reaches its row cap.
    scrollToTopNow();
    await nextFrame();
    await nextFrame();
    if (stale()) return false;
    if (findRow(rowId)) return true;
    let clicks = 0;
    let quiet = 0;
    let noProgress = 0;
    const started = Date.now();
    while (clicks < MAX_EARLIER_STEPS && Date.now() - started <= MAX_EARLIER_MS) {
      if (stale()) return false;
      if (findRow(rowId)) return true;
      const control = doc.querySelector('[data-testid="transcript-earlier"]');
      const controlState = control
        ? control.getAttribute("data-state") || "none"
        : "none";
      if (controlState === "error") break;
      const button = control
        ? control.querySelector(".transcript-earlier-button")
        : null;
      if (button && !button.disabled) {
        clicks += 1;
        scrollToTopNow();
        const beforeRows = rowSignature();
        button.click();
        const changed = await waitForChange(
          beforeRows,
          controlState,
          seq,
          250,
          navGen,
        );
        if (changed) {
          noProgress = 0;
          quiet = 0;
        } else {
          noProgress += 1;
          if (noProgress >= 4) break;
        }
        await nextFrame();
        continue;
      }
      if (controlState === "loading") {
        await sleep(50);
        quiet = 0;
        continue;
      }
      await sleep(60);
      quiet += 1;
      if (quiet >= 8) break;
    }
    return !!findRow(rowId);
  }

  async function jumpToTurn(entry) {
    if (!entry || !state.sessionId || state.disposed) return;
    closeOutline({ returnFocus: false });
    hideRailTip();
    const seq = ++state.jumpSeq;
    const navGeneration = state.navGeneration;
    const aborted = () =>
      state.jumpSeq !== seq ||
      state.disposed ||
      state.navGeneration !== navGeneration;
    const found = await revealRowForJump(entry, seq, navGeneration);
    if (aborted()) return;
    if (!found) {
      if (announceTimer !== null) {
        clearTimeout(announceTimer);
        announceTimer = null;
      }
      live.textContent = t("jumpFailed");
      if (!toggle.hidden) {
        try {
          toggle.focus({ preventScroll: true });
        } catch {
          /* the conversation may have closed meanwhile */
        }
      }
      state.geoKey = "";
      scheduleTick();
      return;
    }
    let row = findRow(entry.rowId);
    if (!row) return;
    scrollRowToLanding(row);
    await nextFrame();
    if (aborted()) return;
    row = findRow(entry.rowId) || row;
    scrollRowToLanding(row);
    flashRow(row);
    try {
      if (!state.tabindexRows.has(row)) {
        state.tabindexRows.set(
          row,
          row.hasAttribute("tabindex") ? row.getAttribute("tabindex") : null,
        );
      }
      row.setAttribute("tabindex", "-1");
      row.focus({ preventScroll: true });
      row.addEventListener("blur", () => restoreRowTabindex(row), {
        once: true,
        signal: lifetime.signal,
      });
    } catch {
      /* a row that refuses focus still scrolls and flashes */
    }
    state.forcedEntry = entry;
    announceTurn(entry);
    updateCurrentTurn(true);
    scheduleTick();
  }

  function isPromptAtStart(entry) {
    const row = findRow(entry.rowId);
    if (!row) return false;
    const top = row.getBoundingClientRect().top;
    const anchor = readingAnchorY();
    if (Math.abs(top - anchor) <= 6) return true;
    const info = scrollInfo();
    return top > anchor && info.top >= info.max - 1;
  }

  async function performStep(direction) {
    const turns = turnsList();
    if (!turns.length || !state.sessionId || state.disposed) return;
    const current =
      state.forcedEntry ||
      computeCurrentEntry() ||
      state.currentEntry ||
      turns[turns.length - 1];
    const index = turns.findIndex((e) => e.rowId === current.rowId);
    if (direction === "prev") {
      if (!isPromptAtStart(current)) {
        await jumpToTurn(current);
        return;
      }
      if (index > 0) await jumpToTurn(turns[index - 1]);
      return;
    }
    if (index >= 0 && index < turns.length - 1) {
      await jumpToTurn(turns[index + 1]);
      return;
    }
    state.forcedEntry = null;
    const bottomBtn = doc.querySelector(".chat-scroll-bottom");
    if (bottomBtn) bottomBtn.click();
    else scrollToEnd();
    await nextFrame();
    updateCurrentTurn(true);
  }

  function clearForcedEntry() {
    state.forcedEntry = null;
    state.navGeneration += 1;
  }

  function restoreRowTabindex(row) {
    if (!state.tabindexRows.has(row)) return;
    const previous = state.tabindexRows.get(row);
    state.tabindexRows.delete(row);
    try {
      if (previous === null) row.removeAttribute("tabindex");
      else row.setAttribute("tabindex", previous);
    } catch {
      /* the row may already be detached */
    }
  }

  function restoreTouchedRows() {
    for (const row of Array.from(state.tabindexRows.keys())) {
      restoreRowTabindex(row);
    }
  }

  async function stepTurn(direction) {
    if (state.stepping) {
      state.pendingStep = direction;
      return;
    }
    const token = ++state.stepToken;
    state.stepping = true;
    try {
      let next = direction;
      while (next) {
        state.pendingStep = null;
        await performStep(next);
        if (token !== state.stepToken || state.disposed) return;
        next = state.pendingStep;
        state.pendingStep = null;
      }
    } finally {
      if (token === state.stepToken) {
        state.stepping = false;
        state.pendingStep = null;
      }
    }
  }

  function isEditableTarget(target) {
    if (!(target instanceof Element)) return false;
    if (target.isContentEditable) return true;
    return !!target.closest(
      "input, textarea, select, [contenteditable=''], [contenteditable='true']",
    );
  }

  /* ---- event wiring ---- */

  function onFilterKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      chooseActive();
    }
  }

  function onListKeyDown(event) {
    const visible = visibleTurns();
    if (!visible.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(visible[0].rowId, { scroll: true });
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(visible[visible.length - 1].rowId, { scroll: true });
    } else if (event.key === "Enter") {
      event.preventDefault();
      chooseActive();
    }
  }

  function menuFocusables() {
    const items = [closeBtn];
    if (!filterWrap.hidden) items.push(filterInput);
    items.push(list);
    if (!retryBtn.hidden) items.push(retryBtn);
    return items;
  }

  function trapMenuFocus(direction) {
    const items = menuFocusables();
    if (!items.length) return;
    const current = items.indexOf(doc.activeElement);
    const next =
      current === -1
        ? direction > 0
          ? 0
          : items.length - 1
        : (current + direction + items.length) % items.length;
    try {
      items[next].focus({ preventScroll: true });
    } catch {
      /* a hidden control cannot take focus */
    }
    syncActiveDescendant();
  }

  function hostModalOpen() {
    const nodes = doc.querySelectorAll(
      'dialog[open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden])',
    );
    for (const node of nodes) {
      if (node === menu) continue;
      if (
        typeof node.getClientRects === "function" &&
        node.getClientRects().length > 0
      ) {
        return true;
      }
    }
    return false;
  }

  function onGlobalKeyDown(event) {
    if (state.menuOpen) {
      if (event.key === "Tab") {
        event.preventDefault();
        trapMenuFocus(event.shiftKey ? -1 : 1);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (doc.activeElement === filterInput && filterInput.value !== "") {
          filterInput.value = "";
          applyFilter();
        } else {
          closeOutline({ returnFocus: true });
        }
      }
      return;
    }
    const direction = hotkeyDirection(event);
    if (!direction) {
      if (
        !isEditableTarget(event.target) &&
        ["PageUp", "PageDown", "Home", "End", " ", "ArrowUp", "ArrowDown"].includes(
          event.key,
        )
      ) {
        clearForcedEntry();
      }
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (hostModalOpen()) return;
    if (!state.sessionId || !turnsList().length) return;
    event.preventDefault();
    runStep(direction);
  }

  function onDocPointerDown(event) {
    if (!state.menuOpen) return;
    const target = event.target;
    if (menu.contains(target) || toggle.contains(target)) return;
    closeOutline({ returnFocus: false });
  }

  function onRailWheel(event) {
    if (!state.sessionId) return;
    clearForcedEntry();
    let dy = event.deltaY;
    if (event.deltaMode === 1) dy *= 16;
    else if (event.deltaMode === 2) dy *= win.innerHeight;
    const info = scrollInfo();
    if (info.el) info.el.scrollTop = clamp(info.top + dy, 0, info.max);
    else win.scrollBy(0, dy);
    event.preventDefault();
    scheduleTick();
  }

  function scheduleTick() {
    if (state.disposed || state.framePending) return;
    state.framePending = true;
    const raf =
      typeof win.requestAnimationFrame === "function"
        ? win.requestAnimationFrame.bind(win)
        : (fn) => setTimeout(fn, 16);
    raf(() => {
      state.framePending = false;
      tick();
    });
  }

  function pendingSignature() {
    const pending = pendingKind();
    return (pending || "") + "|" + (state.sessionId || "");
  }

  function tick() {
    if (state.disposed || doc.hidden) return;
    syncRoute();
    if (!state.sessionId) {
      updateToggle();
      return;
    }
    syncRailGeometry();
    updateCurrentTurn();
    if (state.menuOpen) positionMenu();
    const sig = pendingSignature();
    if (sig !== state.pendingSig) {
      state.pendingSig = sig;
      if (state.outline) {
        renderRail();
        if (state.menuOpen) {
          const scroll = list.scrollTop;
          renderMenuList();
          list.scrollTop = scroll;
          positionMenu();
          setActive(state.activeRowId, { scroll: false });
        }
        syncRailGeometry();
        updateCurrentTurn(true);
      }
    }
  }

  function startTicker() {
    if (state.ticker !== null) return;
    state.ticker = setInterval(() => {
      if (state.sessionId) scheduleTick();
      else stopTicker();
    }, 500);
  }

  function stopTicker() {
    if (state.ticker === null) return;
    clearInterval(state.ticker);
    state.ticker = null;
  }

  function syncRoute() {
    const sid = currentSessionId();
    if (sid === state.sessionId) return;
    state.sessionId = sid;
    outlineToken += 1;
    state.refreshQueued = false;
    state.outline = null;
    state.loading = false;
    state.error = null;
    state.currentEntry = null;
    state.forcedEntry = null;
    state.activeRowId = null;
    state.filter = "";
    state.jumpSeq += 1;
    state.navGeneration += 1;
    state.stepToken += 1;
    restoreTouchedRows();
    state.geoKey = "";
    state.turnFractions = [];
    state.pendingSig = null;
    state.stepping = false;
    state.pendingStep = null;
    if (state.menuOpen) closeOutline({ returnFocus: false });
    hideRailTip();
    outlineRowEls = new Map();
    railTickEls = [];
    railGroups = [];
    railGroupKey = "";
    railTrack.textContent = "";
    railChip.textContent = "";
    updateToggle();
    if (sid) {
      startTicker();
      runRefresh();
    } else {
      stopTicker();
    }
    syncRailGeometry();
    scheduleTick();
  }

  /* ---- listeners ---- */

  on(toggle, "click", () => {
    if (state.menuOpen) closeOutline({ returnFocus: true });
    else openOutline();
  });
  on(closeBtn, "click", () => closeOutline({ returnFocus: true }));
  on(retryBtn, "click", () => {
    runRefresh();
  });
  on(filterInput, "input", applyFilter);
  on(filterInput, "keydown", onFilterKeyDown);
  on(filterInput, "focus", syncActiveDescendant);
  on(list, "keydown", onListKeyDown);
  on(list, "focus", syncActiveDescendant);
  on(scrim, "click", () => closeOutline({ returnFocus: true }));
  on(railRoot, "wheel", onRailWheel, { passive: false });
  on(win, "wheel", clearForcedEntry, { capture: true, passive: true });
  on(doc, "pointerdown", clearForcedEntry, true);
  on(doc, "touchmove", clearForcedEntry, { capture: true, passive: true });
  on(doc, "pointerdown", onDocPointerDown, true);
  on(win, "keydown", onGlobalKeyDown);
  on(win, "hashchange", () => {
    syncRoute();
    scheduleTick();
  });
  on(win, "resize", scheduleTick);
  on(
    doc,
    "scroll",
    (event) => {
      const target = event.target;
      if (target instanceof Node && menu.contains(target)) return;
      scheduleTick();
    },
    { capture: true, passive: true },
  );

  let anchorHandle = null;
  let localeHandle = null;
  const eventHandles = [];

  function cleanup() {
    if (state.disposed) return;
    state.disposed = true;
    state.jumpSeq += 1;
    state.stepToken += 1;
    if (state.flashTimer !== null) clearTimeout(state.flashTimer);
    state.flashTimer = null;
    if (announceTimer !== null) {
      clearTimeout(announceTimer);
      announceTimer = null;
    }
    stopTicker();
    if (localeHandle) {
      try {
        localeHandle.remove();
      } catch {
        /* the runtime may have removed it with its own signal */
      }
    }
    for (const handle of eventHandles) {
      try {
        handle.remove();
      } catch {
        /* already removed with the extension lifetime */
      }
    }
    if (anchorHandle) {
      try {
        anchorHandle.remove();
      } catch {
        /* already removed */
      }
    }
    lifetime.abort();
    doc.documentElement.classList.remove("tn-overlap");
    doc.querySelectorAll(".messages-inner .tn-flash").forEach((row) => {
      row.classList.remove("tn-flash");
    });
    restoreTouchedRows();
    for (const fn of cleanupList) {
      try {
        fn();
      } catch {
        /* best effort removal */
      }
    }
  }

  try {
    anchorHandle = coddy.ui.onAnchor("chat.header", (box) => {
      if (!box) {
        if (toggle.parentElement) toggle.remove();
        return;
      }
      if (!box.contains(toggle)) {
        box.append(toggle);
        updateToggle();
      }
    });

    if (coddy.events && typeof coddy.events.on === "function") {
      eventHandles.push(
        coddy.events.on("tabChanged", () => {
          syncRoute();
          scheduleTick();
        }),
      );
      eventHandles.push(
        coddy.events.on("turnEnded", (event) => {
          if (event && event.sessionId === state.sessionId) runRefresh();
        }),
      );
    }

    if (coddy.i18n && typeof coddy.i18n.onChange === "function") {
      localeHandle = coddy.i18n.onChange(() => {
        applyStaticTexts();
        if (state.outline) {
          renderRail();
          if (state.menuOpen) {
            renderMenuList();
            positionMenu();
            setActive(state.activeRowId, { scroll: false });
          }
        }
      });
    }

    applyStaticTexts();
    syncRoute();
  } catch (error) {
    cleanup();
    throw error;
  }

  return cleanup;
}
