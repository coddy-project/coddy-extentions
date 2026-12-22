/**
 * Chat comments - comment on a selection in the transcript, keep the comments
 * as chips above the composer and send them as part of the prompt.
 *
 * An extension draws in the app origin, and the transcript re-renders while it
 * streams, so a comment is anchored by a text quote (quote + prefix + suffix +
 * offset) instead of DOM nodes: a stored Range would go stale on the next
 * render. The live Range is rebuilt from the quote whenever the transcript
 * changes.
 */

const STORE_PREFIX = "coddy.chat-comments.v1:";
const HIGHLIGHT_NAME = "cc-comment";
const QUOTE_PREVIEW = 72;

// jsdom (the extension test harness) has no animation frames by default.
const raf =
  typeof requestAnimationFrame === "function"
    ? (fn) => requestAnimationFrame(fn)
    : (fn) => setTimeout(() => fn(Date.now()), 16);
const cancelRaf =
  typeof cancelAnimationFrame === "function"
    ? (id) => cancelAnimationFrame(id)
    : (id) => clearTimeout(id);

const MESSAGES = {
  ru: {
    "toolbar.comment": "Комментировать",
    "chips.comment": "Комментарий",
    "chips.confirm": "Удалить",
    "chips.remove": "Удалить комментарии к этому тексту",
    "editor.quote": "Выделенный текст",
    "editor.context": "Контекст",
    "editor.placeholder": "Комментарий к выделенному…",
    "editor.save": "Сохранить",
    "editor.cancel": "Отменить",
    "editor.remove": "Удалить",
    "editor.empty": "Напишите комментарий.",
    "group.add": "Добавить комментарий",
    "group.edit": "Изменить",
    "group.remove": "Удалить",
    "page.title": "Комментарии к диалогу",
    "page.count": "Комментариев: {n}",
    "page.clear": "Очистить всё",
    "page.empty":
      "Комментариев пока нет. Выделите текст в сообщении и нажмите «Комментировать».",
    "page.noSession": "Откройте диалог, чтобы увидеть его комментарии.",
    "page.locate": "Показать в диалоге",
    "menu.open": "Комментарии к диалогу",
    "prompt.selected": "Выделенный текст:",
    "prompt.context": "Контекст:",
    "prompt.comment": "Комментарий пользователя:",
  },
  en: {
    "toolbar.comment": "Comment",
    "chips.comment": "Comment",
    "chips.confirm": "Delete",
    "chips.remove": "Remove the comments on this text",
    "editor.quote": "Selected text",
    "editor.context": "Context",
    "editor.placeholder": "Comment on the selection…",
    "editor.save": "Save",
    "editor.cancel": "Cancel",
    "editor.remove": "Delete",
    "editor.empty": "Write a comment.",
    "group.add": "Add a comment",
    "group.edit": "Edit",
    "group.remove": "Delete",
    "page.title": "Conversation comments",
    "page.count": "Comments: {n}",
    "page.clear": "Clear all",
    "page.empty":
      "No comments yet. Select text in a message and press “Comment”.",
    "page.noSession": "Open a conversation to see its comments.",
    "page.locate": "Show in the conversation",
    "menu.open": "Conversation comments",
    "prompt.selected": "Selected text:",
    "prompt.context": "Context:",
    "prompt.comment": "User comment:",
  },
};

function normalizeLocale(tag) {
  return typeof tag === "string" && tag.toLowerCase().startsWith("ru")
    ? "ru"
    : "en";
}

function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID)
    return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function escapeSelector(value) {
  const text = String(value || "");
  if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(text);
  return text.replace(/["\\]/g, "\\$&");
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * The text of a subtree in document order, with every text node and its start
 * offset. Options are skipped: they are extension UI, not conversation.
 */
function flattenText(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (
        parent &&
        parent.closest(".cc-chips, .cc-popover, .cc-toolbar, .cc-badges, .cc-page")
      )
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, start: text.length });
    text += node.nodeValue;
  }
  return { text, nodes };
}

/** The flat offset of a DOM position, or null when it is outside the text. */
function offsetOf(flat, node, offset) {
  if (node.nodeType === Node.TEXT_NODE) {
    const row = flat.nodes.find((entry) => entry.node === node);
    if (!row) return null;
    return row.start + Math.min(offset, node.nodeValue.length);
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const child = node.childNodes[offset] || null;
    if (child) {
      for (const row of flat.nodes) {
        if (!node.contains(row.node)) continue;
        if (
          child === row.node ||
          (child.contains && child.contains(row.node)) ||
          child.compareDocumentPosition(row.node) & Node.DOCUMENT_POSITION_FOLLOWING
        )
          return row.start;
      }
    }
    let last = null;
    for (const row of flat.nodes) if (node.contains(row.node)) last = row;
    return last ? last.start + last.node.nodeValue.length : null;
  }
  return null;
}

/** The DOM position at a flat offset. End positions stay in the previous node
 * so a range never starts before its own start. */
function positionAt(flat, offset) {
  const rows = flat.nodes;
  for (let i = 0; i < rows.length; i++) {
    const { node, start } = rows[i];
    const length = node.nodeValue.length;
    if (offset < start + length) return { node, offset: offset - start };
    if (offset === start + length) {
      const next = rows[i + 1];
      return next
        ? { node: next.node, offset: 0 }
        : { node, offset: length };
    }
  }
  return null;
}

function rangeFromOffsets(flat, start, end) {
  const from = positionAt(flat, start);
  const to = positionAt(flat, end);
  if (!from || !to) return null;
  const range = document.createRange();
  try {
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
  } catch {
    return null;
  }
  return range;
}

/** The best occurrence of the quote: prefix and suffix break ties, then the
 * stored offset. */
function findQuote(text, comment) {
  const quote = comment.quote;
  if (!quote) return -1;
  let best = -1;
  let bestScore = -Infinity;
  let index = text.indexOf(quote);
  while (index >= 0) {
    let score = 0;
    if (comment.prefix)
      score += text
        .slice(Math.max(0, index - comment.prefix.length), index)
        .endsWith(comment.prefix)
        ? 3
        : -3;
    if (comment.suffix)
      score += text.startsWith(comment.suffix, index + quote.length) ? 3 : -3;
    if (typeof comment.offset === "number")
      score -= Math.min(2, Math.abs(index - comment.offset) / 500);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
    index = text.indexOf(quote, index + 1);
  }
  return best;
}

/** The nearest heading above a position in the transcript, if any. */
function headingAbove(root, node) {
  let best = "";
  for (const heading of root.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    if (heading.contains(node)) {
      best = heading.textContent;
      continue;
    }
    if (
      heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
    )
      best = heading.textContent;
  }
  return best.replace(/\s+/g, " ").trim().slice(0, 120);
}

function canHighlight() {
  return (
    typeof CSS !== "undefined" &&
    !!CSS.highlights &&
    typeof Highlight !== "undefined"
  );
}

export function activate(coddy) {
  const cleanups = [];
  const onCleanup = (fn) => cleanups.push(fn);
  const ac = new AbortController();
  onCleanup(() => ac.abort());
  const listen = (target, type, fn, options = {}) =>
    target.addEventListener(type, fn, {
      ...(typeof options === "boolean" ? { capture: options } : options),
      signal: ac.signal,
    });

  // ---- locale ---------------------------------------------------------

  function readLocale() {
    try {
      return coddy.i18n.locale();
    } catch {
      return "en";
    }
  }
  let locale = normalizeLocale(readLocale());
  function t(key, vars) {
    const dict = MESSAGES[locale] || MESSAGES.en;
    let out = dict[key] ?? MESSAGES.en[key] ?? key;
    for (const [name, value] of Object.entries(vars || {}))
      out = out.split(`{${name}}`).join(String(value));
    return out;
  }

  // ---- theme ----------------------------------------------------------

  const themeNames = [
    "bg",
    "text",
    "muted",
    "accent",
    "danger",
    "link",
    "border",
    "surface",
  ];
  function applyTheme(theme) {
    const root = document.documentElement;
    for (const name of themeNames)
      root.style.setProperty(`--cc-${name}`, theme.colors[name] || "");
  }
  applyTheme(coddy.theme.get());
  const themeWatch = coddy.theme.onChange(applyTheme);
  onCleanup(() => {
    themeWatch.remove();
    for (const name of themeNames)
      document.documentElement.style.removeProperty(`--cc-${name}`);
  });

  // ---- session and stored comments ------------------------------------

  let sessionId = null;
  let comments = [];

  function currentSession() {
    try {
      return coddy.sessions.current() || null;
    } catch {
      return null;
    }
  }

  function storageKey() {
    return STORE_PREFIX + (sessionId || "no-session");
  }

  function loadComments() {
    try {
      const raw = localStorage.getItem(storageKey());
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((row) => row && typeof row === "object")
        .map((row) => ({
          id: typeof row.id === "string" && row.id ? row.id : uid(),
          quote: typeof row.quote === "string" ? row.quote : "",
          prefix: typeof row.prefix === "string" ? row.prefix : "",
          suffix: typeof row.suffix === "string" ? row.suffix : "",
          offset: Number.isFinite(row.offset) ? row.offset : 0,
          rowId: typeof row.rowId === "string" ? row.rowId : "",
          context: typeof row.context === "string" ? row.context : "",
          body: typeof row.body === "string" ? row.body : "",
          createdAt: Number.isFinite(row.createdAt) ? row.createdAt : Date.now(),
        }))
        .filter((row) => row.quote);
    } catch {
      return [];
    }
  }

  function saveComments() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(comments));
    } catch {
      /* Storage full or blocked: the comments still live in this tab. */
    }
  }

  // ---- comment groups -------------------------------------------------

  function groupComments() {
    const groups = new Map();
    for (const comment of comments) {
      let group = groups.get(comment.quote);
      if (!group) groups.set(comment.quote, (group = { quote: comment.quote, items: [] }));
      group.items.push(comment);
    }
    return [...groups.values()];
  }

  function groupNumberOf(comment) {
    const groups = groupComments();
    const index = groups.findIndex((group) => group.items.includes(comment));
    return index + 1;
  }

  function preview(text) {
    const flat = String(text || "").replace(/\s+/g, " ").trim();
    return flat.length > QUOTE_PREVIEW
      ? `${flat.slice(0, QUOTE_PREVIEW)}…`
      : flat;
  }

  // ---- live ranges ----------------------------------------------------

  let rangeById = new Map();

  function resolveRanges() {
    const ranges = new Map();
    const inner = document.querySelector(".messages-inner");
    if (!inner) return ranges;
    const cache = new Map();
    const flatOf = (element) => {
      let flat = cache.get(element);
      if (!flat) cache.set(element, (flat = flattenText(element)));
      return flat;
    };
    // One flat text for the whole transcript: offsets stay comparable with the
    // stored offset, which a row-local search would break.
    const flat = flatOf(inner);
    for (const comment of comments) {
      const index = findQuote(flat.text, comment);
      if (index < 0) continue;
      const range = rangeFromOffsets(flat, index, index + comment.quote.length);
      if (range) ranges.set(comment.id, range);
    }
    return ranges;
  }

  function renderHighlights() {
    rangeById = resolveRanges();
    if (!canHighlight()) return;
    if (rangeById.size === 0) {
      CSS.highlights.delete(HIGHLIGHT_NAME);
      return;
    }
    const highlight = new Highlight();
    for (const range of rangeById.values()) highlight.add(range);
    CSS.highlights.set(HIGHLIGHT_NAME, highlight);
  }

  /** Scrolls the transcript to a comment's text and flashes it. */
  function scrollToComment(comment) {
    renderHighlights();
    const range = rangeById.get(comment.id);
    const node = range && range.startContainer;
    const target =
      node &&
      (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
    if (!target) return false;
    const scroller = target.closest(".chat-scroll");
    if (scroller) {
      // Move the transcript itself, instantly: scrollIntoView also moves other
      // ancestors, and a smooth animation loses to the stream's stick-to-bottom.
      const box = scroller.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      scroller.scrollTop +=
        rect.top - box.top - scroller.clientHeight / 2 + rect.height / 2;
    } else if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "center" });
    }
    const flash = target.closest("[data-row-id]") || target;
    flash.classList.add("cc-flash");
    setTimeout(() => flash.classList.remove("cc-flash"), 1400);
    return true;
  }

  // ---- numbered badges at the selections ------------------------------

  let badgeLayer = null;
  let badgeFrame = 0;

  function renderBadges() {
    if (!badgeLayer) {
      badgeLayer = document.createElement("div");
      badgeLayer.className = "cc-badges";
      document.body.append(badgeLayer);
    }
    badgeLayer.replaceChildren();
    if (!comments.length) return;
    groupComments().forEach((group, index) => {
      let rect = null;
      for (const comment of group.items) {
        const range = rangeById.get(comment.id);
        if (!range) continue;
        const rects = range.getClientRects();
        const last = rects[rects.length - 1] || range.getBoundingClientRect();
        if (last && last.height) rect = last;
      }
      if (!rect) return;
      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = "cc-badge";
      badge.textContent = String(index + 1);
      badge.title = group.quote;
      badge.style.left = `${clamp(rect.right + 2, 0, window.innerWidth - 22)}px`;
      badge.style.top = `${clamp(rect.top - 8, 0, window.innerHeight - 22)}px`;
      badge.addEventListener("click", () =>
        openGroup(group, badge.getBoundingClientRect()),
      );
      badgeLayer.append(badge);
    });
  }

  function scheduleBadges() {
    if (badgeFrame) return;
    badgeFrame = raf(() => {
      badgeFrame = 0;
      renderBadges();
    });
  }

  // ---- chips above the composer ---------------------------------------

  let chips = null;

  function ensureChips() {
    const card = document.querySelector(".composer-card");
    if (!card) {
      chips = null;
      return null;
    }
    if (chips && card.contains(chips)) return chips;
    chips = document.createElement("div");
    chips.className = "cc-chips";
    chips.hidden = true;
    card.prepend(chips);
    return chips;
  }

  function chipButton(label, className, title, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    if (title) {
      button.title = title;
      button.setAttribute("aria-label", title);
    }
    button.addEventListener("click", onClick);
    return button;
  }

  // A chip's × arms the deletion and shows a red confirm button next to it;
  // the arm goes away by itself so a stray click leaves nothing armed.
  let confirming = null;
  let confirmTimer = 0;

  function armConfirm(quote) {
    confirming = quote;
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => {
      confirming = null;
      renderChips();
    }, 5000);
    renderChips();
  }

  function removeGroup(group) {
    confirming = null;
    clearTimeout(confirmTimer);
    comments = comments.filter((comment) => !group.items.includes(comment));
    commit();
  }

  function renderChips() {
    const box = ensureChips();
    if (!box) return;
    box.replaceChildren();
    if (!sessionId || comments.length === 0) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    groupComments().forEach((group, index) => {
      const chip = document.createElement("span");
      chip.className = "cc-chip";
      const main = chipButton(
        `${t("chips.comment")} ${index + 1} · «${preview(group.quote)}»`,
        "cc-chip-main",
        group.quote,
        () => {
          scrollToComment(group.items[0]);
          openGroup(group, chip.getBoundingClientRect());
        },
      );
      chip.append(main);
      if (group.items.length > 1) {
        const more = document.createElement("span");
        more.className = "cc-chip-more";
        more.textContent = `+${group.items.length - 1}`;
        chip.append(more);
      }
      chip.append(
        chipButton("×", "cc-chip-remove", t("chips.remove"), () =>
          armConfirm(group.quote),
        ),
      );
      if (confirming === group.quote) {
        chip.append(
          chipButton(
            t("chips.confirm"),
            "cc-chip-confirm",
            t("chips.confirm"),
            () => removeGroup(group),
          ),
        );
      }
      box.append(chip);
    });
  }

  // ---- popover: one editor, or the list of a group ---------------------

  let popover = null;

  function closePopover() {
    const had = !!popover;
    popover?.remove();
    popover = null;
    if (had) scheduleToolbar();
  }

  function placePopover(box, rect) {
    document.body.append(box);
    const margin = 8;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = clamp(rect.left, margin, window.innerWidth - width - margin);
    let top = rect.bottom + margin;
    if (top + height > window.innerHeight - margin)
      top = Math.max(margin, rect.top - height - margin);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    popover = box;
  }

  function quoteBlock(text) {
    const quote = document.createElement("div");
    quote.className = "cc-quote";
    quote.textContent = text;
    return quote;
  }

  /**
   * The comment editor. `anchor` is the text quote of the selection; `commentId`
   * edits an existing comment, otherwise Save adds one.
   */
  function openEditor({ rect, quote, body = "", commentId = null, anchor }) {
    closePopover();
    const box = document.createElement("div");
    box.className = "cc-popover";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", t("editor.quote"));
    box.append(quoteBlock(quote));
    if (anchor && anchor.context) {
      const context = document.createElement("div");
      context.className = "cc-context";
      context.textContent = `${t("editor.context")}: ${anchor.context}`;
      box.append(context);
    }

    const input = document.createElement("textarea");
    input.className = "cc-input";
    input.placeholder = t("editor.placeholder");
    input.value = body;
    box.append(input);

    const actions = document.createElement("div");
    actions.className = "cc-actions";

    const remove = commentId
      ? chipButton(t("editor.remove"), "cc-btn cc-btn-danger", "", () => {
          comments = comments.filter((comment) => comment.id !== commentId);
          closePopover();
          commit();
        })
      : null;

    const cancel = chipButton(t("editor.cancel"), "cc-btn", "", () =>
      closePopover(),
    );
    const save = chipButton(t("editor.save"), "cc-btn cc-btn-primary", "", () => {
      const value = input.value.trim();
      if (!value) {
        input.focus();
        input.placeholder = t("editor.empty");
        return;
      }
      if (commentId) {
        const comment = comments.find((row) => row.id === commentId);
        if (comment) comment.body = value;
      } else if (anchor) {
        comments.push({
          id: uid(),
          quote: anchor.quote,
          prefix: anchor.prefix,
          suffix: anchor.suffix,
          offset: anchor.offset,
          rowId: anchor.rowId,
          context: anchor.context || "",
          body: value,
          createdAt: Date.now(),
        });
      }
      closePopover();
      commit();
    });

    if (remove) actions.append(remove);
    actions.append(cancel, save);
    box.append(actions);
    placePopover(box, rect);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePopover();
      }
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        save.click();
      }
    };
    input.addEventListener("keydown", onKey);
  }

  function openGroup(group, rect) {
    closePopover();
    const box = document.createElement("div");
    box.className = "cc-popover";
    box.append(quoteBlock(group.quote));
    const list = document.createElement("div");
    list.className = "cc-group-list";
    group.items.forEach((comment) => {
      const row = document.createElement("div");
      row.className = "cc-group-row";
      const body = document.createElement("div");
      body.className = "cc-group-body";
      body.textContent = comment.body;
      body.title = t("page.locate");
      body.style.cursor = "pointer";
      body.addEventListener("click", () => scrollToComment(comment));
      const actions = document.createElement("div");
      actions.className = "cc-group-actions";
      actions.append(
        chipButton(t("group.edit"), "cc-btn", "", () =>
          openEditor({
            rect: row.getBoundingClientRect(),
            quote: comment.quote,
            body: comment.body,
            commentId: comment.id,
            anchor: comment,
          }),
        ),
        chipButton(t("group.remove"), "cc-btn cc-btn-danger", "", () => {
          comments = comments.filter((row) => row.id !== comment.id);
          closePopover();
          commit();
        }),
      );
      row.append(body, actions);
      list.append(row);
    });
    box.append(list);
    const actions = document.createElement("div");
    actions.className = "cc-actions";
    actions.append(
      chipButton(t("group.add"), "cc-btn cc-btn-primary", "", () => {
        const first = group.items[0];
        openEditor({
          rect: box.getBoundingClientRect(),
          quote: group.quote,
          anchor: first,
        });
      }),
      chipButton(t("editor.cancel"), "cc-btn", "", () => closePopover()),
    );
    box.append(actions);
    placePopover(box, rect);
  }

  // ---- the toolbar at a selection -------------------------------------

  let toolbar = null;
  let pending = null;
  let selectionTimer = 0;
  // The selection the toolbar was dismissed for: it stays hidden until the
  // selection collapses or moves to another text.
  let suppressed = null;

  function hideToolbar() {
    if (toolbar) toolbar.hidden = true;
  }

  function suppressToolbar(anchor) {
    suppressed = anchor ? { quote: anchor.quote, offset: anchor.offset } : null;
    hideToolbar();
  }

  function sameAnchor(a, b) {
    return !!a && !!b && a.quote === b.quote && a.offset === b.offset;
  }

  function groupForQuote(quote) {
    return groupComments().find((group) => group.quote === quote) || null;
  }

  function captureSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0)
      return null;
    const range = selection.getRangeAt(0);
    const inner = document.querySelector(".messages-inner");
    if (
      !inner ||
      !inner.contains(range.startContainer) ||
      !inner.contains(range.endContainer)
    )
      return null;
    const flat = flattenText(inner);
    const start = offsetOf(flat, range.startContainer, range.startOffset);
    const end = offsetOf(flat, range.endContainer, range.endOffset);
    if (start == null || end == null) return null;
    const from = Math.min(start, end);
    const to = Math.max(start, end);
    const quote = flat.text.slice(from, to);
    if (!quote.trim()) return null;
    const root =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    const row = root && root.closest ? root.closest("[data-row-id]") : null;
    return Object.freeze({
      quote,
      prefix: flat.text.slice(Math.max(0, from - 48), from),
      suffix: flat.text.slice(to, to + 48),
      offset: from,
      rowId: (row && row.getAttribute("data-row-id")) || "",
      context: headingAbove(inner, range.startContainer),
    });
  }

  function updateToolbar() {
    // While the editor or the comment list is open, the icon stays at the
    // selection even if the browser collapses it on focus.
    if (popover) return;
    const captured = captureSelection();
    if (!captured) {
      pending = null;
      suppressed = null;
      hideToolbar();
      return;
    }
    if (sameAnchor(captured, suppressed)) {
      pending = captured;
      hideToolbar();
      return;
    }
    suppressed = null;
    pending = captured;
    const selection = window.getSelection();
    const range = selection.getRangeAt(0);
    const rects = range.getClientRects ? range.getClientRects() : [];
    const rect =
      rects[rects.length - 1] ||
      (range.getBoundingClientRect
        ? range.getBoundingClientRect()
        : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
    const group = groupForQuote(captured.quote);
    const groupNumber = group ? groupComments().indexOf(group) + 1 : 0;
    if (!toolbar) {
      toolbar = document.createElement("button");
      toolbar.type = "button";
      toolbar.className = "cc-toolbar";
      // Keep the selection alive while the button is pressed.
      toolbar.addEventListener("mousedown", (event) => event.preventDefault());
      toolbar.addEventListener("click", () => {
        if (!pending || !toolbar) return;
        const anchor = pending;
        const rectAtClick = toolbar.getBoundingClientRect();
        const existing = groupForQuote(anchor.quote);
        if (existing) openGroup(existing, rectAtClick);
        else
          openEditor({
            rect: rectAtClick,
            quote: anchor.quote,
            anchor,
          });
      });
      document.body.append(toolbar);
    }
    toolbar.textContent = groupNumber ? String(groupNumber) : "💬";
    toolbar.title = groupNumber
      ? `${t("chips.comment")} ${groupNumber}`
      : t("toolbar.comment");
    toolbar.setAttribute("aria-label", toolbar.title);
    toolbar.classList.toggle("cc-toolbar--numbered", !!groupNumber);
    toolbar.hidden = false;
    const width = toolbar.offsetWidth || 24;
    const height = toolbar.offsetHeight || 24;
    toolbar.style.left = `${clamp(
      rect.right + 6,
      8,
      window.innerWidth - width - 8,
    )}px`;
    toolbar.style.top = `${clamp(
      rect.top + rect.height / 2 - height / 2,
      8,
      window.innerHeight - height - 8,
    )}px`;
  }

  function scheduleToolbar() {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(updateToolbar, 120);
  }

  // ---- committing state ----------------------------------------------

  let pageRender = null;

  function commit() {
    saveComments();
    renderChips();
    renderHighlights();
    scheduleBadges();
    if (pageRender) pageRender();
  }

  function reloadSession() {
    sessionId = currentSession();
    comments = loadComments();
    closePopover();
    renderChips();
    renderHighlights();
    scheduleBadges();
    if (pageRender) pageRender();
  }

  // ---- sending the comments with the prompt ---------------------------

  let sendPending = false;
  let replaying = false;
  let replayKind = "";
  let sentText = "";
  let sentBlock = "";

  function commentBlock() {
    const lines = [];
    comments.forEach((comment, index) => {
      lines.push("<coddy-comment>");
      if (comment.context) {
        lines.push(`${index + 1}. ${t("prompt.context")} ${comment.context}`);
        lines.push(t("prompt.selected"));
      } else {
        lines.push(`${index + 1}. ${t("prompt.selected")}`);
      }
      lines.push(comment.quote.trim());
      lines.push(t("prompt.comment"));
      lines.push((comment.body || "").trim());
      lines.push("</coddy-comment>");
      lines.push("");
    });
    return lines.length ? `${lines.join("\n")}\n` : "";
  }

  function sendButton() {
    const button = document.querySelector("#btn-send");
    if (!button || button.disabled) return null;
    if (
      button.classList.contains("composer-send-stop") ||
      button.dataset.queue === "true"
    )
      return null;
    return button;
  }

  function replaySend() {
    replaying = true;
    setTimeout(() => {
      replaying = false;
    }, 1000);
    if (replayKind === "enter") {
      const area = document.querySelector("#composer");
      if (area)
        area.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          }),
        );
    } else {
      document.querySelector("#btn-send")?.click();
    }
  }

  /**
   * Puts the comment block into the draft and replays the send once React has
   * committed it. The send handlers of the composer read the draft of their
   * render, so a block inserted in the same click is lost.
   */
  function interceptSend(event, kind) {
    if (replaying) {
      replaying = false;
      return false;
    }
    if (!sessionId || comments.length === 0) return false;
    if (!sendButton()) return false;
    const area = document.querySelector("#composer");
    const draft = area ? area.value : coddy.composer.getText();
    const block = commentBlock();
    if (!block) return false;
    event.preventDefault();
    event.stopPropagation();
    if (sendPending) return true;
    const text = block + draft;
    sendPending = true;
    replayKind = kind;
    sentText = text;
    sentBlock = block;
    coddy.composer.setText(text);
    const started = Date.now();
    let waitTimer = 0;
    const wait = () => {
      waitTimer = 0;
      if (typeof document === "undefined") return;
      const now = document.querySelector("#composer");
      if (now && (now.value === text || coddy.composer.getText() === text)) {
        sendPending = false;
        replaySend();
        return;
      }
      if (Date.now() - started > 1000) {
        sendPending = false;
        console.warn(
          "chat-comments: the composer did not take the comment block",
        );
        replaySend();
        return;
      }
      waitTimer = setTimeout(wait, 0);
    };
    waitTimer = setTimeout(wait, 0);
    onCleanup(() => clearTimeout(waitTimer));
    return true;
  }

  function stripBlock(block) {
    const head = block.trimEnd();
    if (!head) return;
    const started = Date.now();
    const check = () => {
      try {
        const current = coddy.composer.getText();
        if (current.startsWith(head)) {
          coddy.composer.setText(
            current.slice(head.length).replace(/^\n+/, ""),
          );
          return;
        }
      } catch {
        return;
      }
      if (Date.now() - started < 2000) setTimeout(check, 50);
    };
    check();
  }

  /**
   * Watches the POST of the send: a taken prompt clears the comments, a
   * refused one leaves the operator's own draft in the field, without the
   * block.
   */
  const originalFetch = window.fetch;
  const observedFetch = function (input, init) {
    const promise = originalFetch.apply(this, arguments);
    try {
      const url =
        typeof input === "string"
          ? input
          : input instanceof Request
            ? input.url
            : "";
      if (
        sentText &&
        url.includes("/v1/responses") &&
        init &&
        typeof init.body === "string"
      ) {
        let body = null;
        try {
          body = JSON.parse(init.body);
        } catch {
          body = null;
        }
        if (body && body.input === sentText.trim()) {
          const block = sentBlock;
          sentText = "";
          sentBlock = "";
          promise.then(
            (response) => {
              if (response.ok) {
                comments = [];
                commit();
              } else {
                stripBlock(block);
              }
            },
            () => stripBlock(block),
          );
        }
      }
    } catch {
      /* Observing fetches never breaks a fetch. */
    }
    return promise;
  };
  window.fetch = observedFetch;
  onCleanup(() => {
    if (window.fetch === observedFetch) window.fetch = originalFetch;
  });

  // ---- the page in the Extensions menu --------------------------------

  const page = coddy.ui.registerPage({
    id: "comments",
    title: t("page.title"),
    mount(element) {
      element.classList.add("cc-page");
      const render = () => {
        element.replaceChildren();
        const head = document.createElement("div");
        head.className = "cc-page-head";
        const count = document.createElement("strong");
        count.textContent = t("page.count", { n: comments.length });
        head.append(count);
        if (comments.length) {
          head.append(
            chipButton(t("page.clear"), "cc-btn cc-btn-danger", "", () => {
              comments = [];
              commit();
            }),
          );
        }
        element.append(head);
        const hint = document.createElement("p");
        hint.className = "cc-page-empty";
        if (!sessionId) {
          hint.textContent = t("page.noSession");
          element.append(hint);
          return;
        }
        if (!comments.length) {
          hint.textContent = t("page.empty");
          element.append(hint);
          return;
        }
        groupComments().forEach((group, index) => {
          group.items.forEach((comment) => {
            const row = document.createElement("div");
            row.className = "cc-page-row";
            const rowHead = document.createElement("div");
            rowHead.className = "cc-page-row-head";
            const number = document.createElement("span");
            number.className = "cc-page-num";
            number.textContent = String(index + 1);
            const actions = document.createElement("div");
            actions.className = "cc-page-actions";
            actions.append(
              chipButton(t("page.locate"), "cc-btn", "", () =>
                scrollToComment(comment),
              ),
              chipButton(t("group.edit"), "cc-btn", "", () =>
                openEditor({
                  rect: row.getBoundingClientRect(),
                  quote: comment.quote,
                  body: comment.body,
                  commentId: comment.id,
                  anchor: comment,
                }),
              ),
              chipButton(t("group.remove"), "cc-btn cc-btn-danger", "", () => {
                comments = comments.filter((item) => item.id !== comment.id);
                commit();
              }),
            );
            rowHead.append(number, actions);
            row.append(rowHead, quoteBlock(comment.quote));
            const body = document.createElement("div");
            body.className = "cc-group-body";
            body.textContent = comment.body;
            row.append(body);
            element.append(row);
          });
        });
      };
      pageRender = render;
      render();
      return () => {
        if (pageRender === render) pageRender = null;
        element.classList.remove("cc-page");
        element.replaceChildren();
      };
    },
  });
  onCleanup(() => page.remove());

  const menu = coddy.ui.registerMenuItem({
    id: "open-comments",
    title: t("menu.open"),
    onSelect: () => coddy.ui.openPage("comments"),
  });
  onCleanup(() => menu.remove());

  // ---- wiring ---------------------------------------------------------

  listen(document, "mouseup", scheduleToolbar);
  listen(document, "keyup", scheduleToolbar);
  listen(document, "selectionchange", scheduleToolbar);
  listen(window, "blur", () => {
    if (toolbar && !toolbar.hidden) suppressToolbar(pending);
  });
  listen(window, "scroll", scheduleBadges, { passive: true, capture: true });
  listen(window, "resize", scheduleBadges);

  listen(
    document,
    "pointerdown",
    (event) => {
      const target = event.target;
      const insidePopover =
        !!popover && target instanceof Node && popover.contains(target);
      if (
        toolbar &&
        !toolbar.hidden &&
        target instanceof Node &&
        !toolbar.contains(target) &&
        !insidePopover
      )
        // The browser may keep reporting the same selection after a click
        // elsewhere; remember it so the next selectionchange does not bring
        // the button back.
        suppressToolbar(pending);
      if (!popover) return;
      if (!(target instanceof Node)) return;
      if (insidePopover) return;
      if (
        target instanceof Element &&
        target.closest(".cc-badge, .cc-chip, .cc-page")
      )
        return;
      closePopover();
    },
    true,
  );
  listen(
    document,
    "keydown",
    (event) => {
      if (event.key === "Escape" && popover) {
        event.preventDefault();
        closePopover();
      }
    },
    true,
  );

  listen(
    document,
    "click",
    (event) => {
      const target = event.target;
      const button =
        target instanceof Element ? target.closest("#btn-send") : null;
      if (!button) return;
      if (!sessionId || comments.length === 0) return;
      if (
        button.classList.contains("composer-send-stop") ||
        button.dataset.queue === "true"
      )
        return;
      interceptSend(event, "click");
    },
    true,
  );

  listen(
    document,
    "keydown",
    (event) => {
      if (
        event.key !== "Enter" ||
        event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.isComposing ||
        event.defaultPrevented
      )
        return;
      const target = event.target;
      if (!(target instanceof HTMLTextAreaElement) || target.id !== "composer")
        return;
      if (!sessionId || comments.length === 0) return;
      const slash = document.querySelector(".slash-menu");
      if (slash && slash.getClientRects().length) return;
      interceptSend(event, "enter");
    },
    true,
  );

  const routeWatch = coddy.events.on("tabChanged", () => {
    const next = currentSession();
    if (next !== sessionId) reloadSession();
  });
  onCleanup(() => routeWatch.remove());

  let localeWatch = null;
  try {
    localeWatch = coddy.i18n.onChange((next) => {
      locale = normalizeLocale(next);
      page.update({ title: t("page.title") });
      menu.update({ title: t("menu.open") });
      renderChips();
      closePopover();
      if (pageRender) pageRender();
    });
  } catch {
    /* No locale channel: the labels keep the locale of activation. */
  }
  if (localeWatch) onCleanup(() => localeWatch.remove());

  let mutationTimer = 0;
  const observer = new MutationObserver(() => {
    clearTimeout(mutationTimer);
    mutationTimer = setTimeout(() => {
      const card = document.querySelector(".composer-card");
      if (card && (!chips || !card.contains(chips))) renderChips();
      renderHighlights();
      scheduleBadges();
    }, 200);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  onCleanup(() => {
    observer.disconnect();
    clearTimeout(mutationTimer);
  });

  reloadSession();

  onCleanup(() => {
    toolbar?.remove();
    popover?.remove();
    chips?.remove();
    badgeLayer?.remove();
    clearTimeout(selectionTimer);
    if (badgeFrame) cancelRaf(badgeFrame);
    if (canHighlight()) CSS.highlights.delete(HIGHLIGHT_NAME);
  });

  return () => {
    for (const fn of cleanups.reverse()) {
      try {
        fn();
      } catch {
        /* One failing cleanup must not keep the rest from running. */
      }
    }
  };
}
