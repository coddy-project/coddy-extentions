/* Eye of Sauron extension: a lidless fiery eye that watches a chat session.
   The session's state becomes the Eye's manners: it half-sleeps and blinks
   while the chat is quiet, scans the line being read, locks on the writing
   tip while an answer streams, watches the tower's work while a turn runs,
   searches when the newest line is out of sight, burns for a pending
   decision and turns to the composer while a draft is held. Prefix `se-`
   keeps clear of host classes; the eye is decorative and takes no clicks. */

const EYE_SIZE = 112;
const EYE_SIZE_NARROW = 56;
const NARROW_WIDTH = 640;
const MARGIN_PX = 16;
const RELAYOUT_MS = 120;
const MAX_GAZE_X = 16;
const MAX_GAZE_Y = 10;
const GAZE_HALF_LIFE_MS = 110;
const BOX_HALF_LIFE_MS = 150;
const PUPIL_HALF_LIFE_MS = 120;
const LINE_HOVER_PX = 22;
const READING_ANCHOR = 0.42;
const WRITING_ANCHOR_PAD = 26;
const BOTTOM_SLACK_PX = 48;
const SEARCH_SWEEP_PERIOD_MS = 220;
const SEARCH_SWEEP_PX = 15;
const SCAN_PERIOD_MS = 1500;
const BLINK_DURATION_MS = 190;
const BLINK_MIN_GAP_MS = 4200;
const BLINK_MAX_GAP_MS = 9000;
const ROW_SCAN_LIMIT = 8;
const TEXT_NODE_LIMIT = 400;

/** Pupil width per state, in viewBox units: the Eye's slit widens as its
 *  attention fixes on one thing and narrows to a hairline when it rests. */
const PUPIL_RX = {
  idle: 4.4,
  summoned: 5.4,
  working: 5.0,
  writing: 6.2,
  demand: 9.6,
  searching: 4.6,
};

const EYE_MARKUP = `<svg class="se-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="se-glow-grad" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffd27a" stop-opacity=".85"/>
      <stop offset="45%" stop-color="#ff6a10" stop-opacity=".45"/>
      <stop offset="100%" stop-color="#ff3c00" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="se-iris-grad" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff4c2"/>
      <stop offset="30%" stop-color="#ffc21a"/>
      <stop offset="62%" stop-color="#ff6a00"/>
      <stop offset="86%" stop-color="#b62200"/>
      <stop offset="100%" stop-color="#4a0700"/>
    </radialGradient>
    <linearGradient id="se-rim-grad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffd884"/>
      <stop offset="50%" stop-color="#ff8a1f"/>
      <stop offset="100%" stop-color="#a51f00"/>
    </linearGradient>
    <clipPath id="se-socket-clip">
      <path d="M6 61 Q60 6 114 61 Q60 116 6 61 Z"/>
    </clipPath>
  </defs>
  <circle class="se-halo" cx="60" cy="61" r="58" fill="url(#se-glow-grad)"/>
  <g class="se-lids">
    <g clip-path="url(#se-socket-clip)">
      <rect x="0" y="0" width="120" height="122" fill="#210404"/>
      <g class="se-gaze">
        <circle cx="60" cy="61" r="30" fill="url(#se-iris-grad)"/>
        <circle cx="60" cy="61" r="30" fill="none" stroke="#ffbe4d" stroke-width="1.2" opacity=".7"/>
        <ellipse class="se-pupil" cx="60" cy="61" rx="4.4" ry="23" fill="#180000"/>
        <ellipse class="se-pupil-core" cx="60" cy="61" rx="2" ry="20" fill="#3a0400" opacity=".8"/>
        <circle cx="48" cy="47" r="4.6" fill="#fff6cf" opacity=".6"/>
      </g>
    </g>
    <path class="se-lid" d="M6 61 Q60 6 114 61" fill="none" stroke="url(#se-rim-grad)" stroke-width="2.4" stroke-linecap="round"/>
    <path class="se-lid" d="M6 61 Q60 116 114 61" fill="none" stroke="url(#se-rim-grad)" stroke-width="2.4" stroke-linecap="round"/>
  </g>
  <g class="se-flames">
    <path class="se-flame" d="M22 42 C16 31 21 22 30 15 C27 25 33 30 35 39 Z"/>
    <path class="se-flame" d="M52 34 C50 22 57 14 66 10 C61 20 66 26 68 34 Z"/>
    <path class="se-flame" d="M84 40 C88 28 84 20 92 12 C92 23 99 27 98 40 Z"/>
  </g>
</svg>`;

/* ---------- pure helpers (exported for test/examples.test.ts) ---------- */

/** Groups the client rects of a row's text nodes into one rect per rendered
 *  line, sorted top to bottom. Rects whose vertical centres sit within
 *  `tolerance` pixels belong to the same line. */
export function linesFromRects(rects, tolerance = 3) {
  const spread = Math.max(0, Number(tolerance) || 0);
  const sorted = [];
  for (const rect of rects ?? []) {
    if (!rect) continue;
    const left = Number(rect.left);
    const right = Number(rect.right);
    const top = Number(rect.top);
    const bottom = Number(rect.bottom);
    if (![left, right, top, bottom].every(Number.isFinite)) continue;
    if (right - left < 0.5 || bottom - top < 0.5) continue;
    sorted.push({ left, right, top, bottom, center: (top + bottom) / 2 });
  }
  sorted.sort((a, b) => a.center - b.center || a.left - b.left);
  const lines = [];
  for (const rect of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.center - rect.center) <= spread) {
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
      line.top = Math.min(line.top, rect.top);
      line.bottom = Math.max(line.bottom, rect.bottom);
      line.center = (line.top + line.bottom) / 2;
      continue;
    }
    lines.push({ ...rect });
  }
  return lines;
}

/** Index of the line closest to `anchorY`, or -1 when there is none. */
export function watchedLineIndex(lines, anchorY) {
  const anchor = Number(anchorY);
  let best = -1;
  let bestDistance = Infinity;
  (lines ?? []).forEach((line, index) => {
    const center = Number.isFinite(line?.center)
      ? line.center
      : (Number(line?.top) + Number(line?.bottom)) / 2;
    if (!Number.isFinite(center) || !Number.isFinite(anchor)) return;
    const distance = Math.abs(center - anchor);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

/** The vertical position inside the transcript that the eye watches: the
 *  newest line while a turn runs, otherwise the reader's line. */
export function anchorYFor(viewport, newest) {
  const top = Number(viewport?.top) || 0;
  const height = Math.max(0, Number(viewport?.height) || 0);
  const bottom = Number.isFinite(Number(viewport?.bottom))
    ? Number(viewport.bottom)
    : top + height;
  if (newest) return Math.max(top, bottom - WRITING_ANCHOR_PAD);
  return top + height * READING_ANCHOR;
}

/** The point of a line the eye looks at: the end of its text. */
export function lineTarget(line) {
  if (!line) return null;
  const right = Number(line.right);
  const center = Number.isFinite(Number(line.center))
    ? Number(line.center)
    : (Number(line.top) + Number(line.bottom)) / 2;
  if (!Number.isFinite(right) || !Number.isFinite(center)) return null;
  return { x: right, y: center };
}

/** Pupil offset in eye units, clamped to an ellipse and saturating with
 *  distance so a line close to the eye still moves the pupil. */
export function gazeOffset(eye, target, maxX = MAX_GAZE_X, maxY = MAX_GAZE_Y) {
  const dx = Number(target?.x) - Number(eye?.x);
  const dy = Number(target?.y) - Number(eye?.y);
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < 1e-6) {
    return { x: 0, y: 0, distance: 0 };
  }
  const strength = 0.3 + 0.7 * Math.min(1, distance / 520);
  return {
    x: (dx / distance) * Number(maxX) * strength,
    y: (dy / distance) * Number(maxY) * strength,
    distance,
  };
}

/** Frame-rate independent smoothing step towards `target`. */
export function approach(current, target, deltaMs, halfLifeMs = GAZE_HALF_LIFE_MS) {
  const to = Number(target);
  const from = Number(current);
  if (!Number.isFinite(to)) return Number.isFinite(from) ? from : 0;
  if (!Number.isFinite(from)) return to;
  const dt = Math.max(0, Math.min(250, Number(deltaMs) || 0));
  const life = Math.max(1, Number(halfLifeMs) || GAZE_HALF_LIFE_MS);
  return from + (to - from) * (1 - 2 ** (-dt / life));
}

/** Where the eye box lands: in the right margin beside the column when that
 *  margin fits the eye, otherwise inside the column's top-right corner. On a
 *  wide screen the eye rides beside the watched line; otherwise it stays put
 *  and only the pupil follows. */
export function eyePlacement(options) {
  const size = Math.max(16, Number(options?.size) || EYE_SIZE);
  const gap = Math.max(0, Number(options?.gap ?? MARGIN_PX));
  const viewWidth = Math.max(size + gap * 2, Number(options?.viewWidth) || 1280);
  const viewHeight = Math.max(size + gap * 2, Number(options?.viewHeight) || 900);
  const columnRight = Number(options?.columnRight);
  const columnTop = Number(options?.columnTop);
  const columnBottom = Number(options?.columnBottom);
  const lineCenter = Number(options?.lineCenter);
  const right = Number.isFinite(columnRight) ? columnRight : viewWidth - gap;
  const top = Number.isFinite(columnTop) ? columnTop : 0;
  const bottom = Number.isFinite(columnBottom) ? columnBottom : viewHeight;
  const inMargin = viewWidth - right >= size + gap;
  const maxX = Math.max(gap, viewWidth - size - gap);
  const wantedX = inMargin
    ? Math.min(right + gap, maxX)
    : Math.min(right, viewWidth - gap) - size;
  const minY = Math.max(gap, top + 8);
  const maxY = Math.max(minY, Math.min(viewHeight, bottom) - size - 8);
  const wantedY = inMargin && Number.isFinite(lineCenter)
    ? lineCenter - size / 2
    : minY;
  return {
    x: Math.max(gap, Math.min(maxX, wantedX)),
    y: Math.max(minY, Math.min(maxY, wantedY)),
    inMargin,
  };
}

/** A slow wander the eye falls back to when no line is on screen. */
export function driftOffset(timeMs, maxX = 4, maxY = 3) {
  const t = Number(timeMs) || 0;
  return { x: Math.sin(t / 1100) * maxX, y: Math.sin(t / 1700 + 0.7) * maxY };
}

/** Eyelid closure for a blink: 0 open, 1 fully shut. */
export function blinkAmount(elapsedMs, durationMs = BLINK_DURATION_MS) {
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  const duration = Math.max(1, Number(durationMs) || BLINK_DURATION_MS);
  if (elapsed >= duration) return 0;
  const progress = elapsed / duration;
  return progress < 0.4 ? progress / 0.4 : (1 - progress) / 0.6;
}

/** Whether the transcript is scrolled to its newest line. A turn's writing
 *  tip is only in sight when it is. */
export function isAtBottom(metrics, slack = BOTTOM_SLACK_PX) {
  const scrollHeight = Number(metrics?.scrollHeight);
  const scrollTop = Number(metrics?.scrollTop);
  const clientHeight = Number(metrics?.clientHeight);
  if (![scrollHeight, scrollTop, clientHeight].every(Number.isFinite)) {
    return true;
  }
  const gap = Math.max(0, Number(slack) || 0);
  return scrollHeight - scrollTop - clientHeight <= gap;
}

/** The manners of the Eye for one moment of the session.
 *  - `demand`: a permission or question prompt waits for the operator.
 *  - `searching`: a turn runs, but its newest line is scrolled out of sight.
 *  - `writing`: an answer streams into view, the writing tip is watched.
 *  - `working`: a turn runs with preparing, thinking, waiting or tool rows.
 *  - `summoned`: the chat is quiet and the composer holds a draft.
 *  - `idle`: nothing to watch but the line being read. */
export function eyeStateFor(input) {
  const activity = String(input?.activity ?? "");
  if (
    input?.permissionPending === true ||
    input?.questionPending === true ||
    activity === "permission" ||
    activity === "question"
  ) {
    return "demand";
  }
  if (input?.turnActive === true) {
    if (input?.atBottom === false) return "searching";
    return activity === "writing" ? "writing" : "working";
  }
  if (String(input?.draft ?? "").trim()) return "summoned";
  return "idle";
}

/** Pupil width for a state in viewBox units. */
export function pupilRadiusFor(state) {
  return Number.isFinite(PUPIL_RX[state]) ? PUPIL_RX[state] : PUPIL_RX.idle;
}

/** The lidless Eye closes only when the chat is quiet; any pending thing
 *  keeps it open. */
export function blinkAllowed(state) {
  return state === "idle";
}

/** Where along the watched line the resting eye reads: a slow sweep from the
 *  line's left edge to its right and back, as a fraction of its width. */
export function scanFraction(timeMs, periodMs = SCAN_PERIOD_MS) {
  const period = Math.max(1, Number(periodMs) || SCAN_PERIOD_MS);
  return 0.5 + 0.5 * Math.sin((Number(timeMs) || 0) / period);
}

/** Horizontal pupil offset, in viewBox units, of a searching Eye: it sweeps
 *  fast from side to side because the line it wants is out of sight. */
export function searchOffset(timeMs, amplitude = SEARCH_SWEEP_PX) {
  const period = Math.max(1, SEARCH_SWEEP_PERIOD_MS);
  return Math.sin((Number(timeMs) || 0) / period) * Number(amplitude);
}

/* ---------- DOM ---------- */

const LID_CENTER = { x: 60, y: 61 };
const EMPTY_STATUS = {
  turnActive: false,
  activity: "",
  permissionPending: false,
  questionPending: false,
};

/** The rects of every visible text node inside one transcript row. */
function textRects(row, doc) {
  const walker = doc.createTreeWalker(row, NodeFilter.SHOW_TEXT, null);
  const range = doc.createRange();
  const rects = [];
  let node = walker.nextNode();
  let steps = 0;
  while (node && rects.length < TEXT_NODE_LIMIT && steps < TEXT_NODE_LIMIT * 3) {
    steps++;
    if ((node.nodeValue ?? "").trim()) {
      range.selectNodeContents(node);
      const list = range.getClientRects();
      for (let index = 0; index < list.length; index++) {
        const rect = list[index];
        rects.push({
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        });
      }
    }
    node = walker.nextNode();
  }
  return rects;
}

/** The rendered line nearest `anchorY` among the transcript rows in view. */
function watchedLine(inner, viewport, anchorY, doc) {
  const rows = [];
  for (const row of inner.querySelectorAll("[data-row-id]")) {
    const rect = row.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    if (rect.bottom < viewport.top || rect.top > viewport.bottom) continue;
    const distance = anchorY < rect.top
      ? rect.top - anchorY
      : anchorY > rect.bottom
        ? anchorY - rect.bottom
        : 0;
    rows.push({ row, distance });
  }
  rows.sort((a, b) => a.distance - b.distance);
  for (const entry of rows.slice(0, ROW_SCAN_LIMIT)) {
    const lines = linesFromRects(textRects(entry.row, doc));
    if (!lines.length) continue;
    const index = watchedLineIndex(lines, anchorY);
    if (index >= 0) return lines[index];
  }
  return null;
}

/** The pending permission or question card in view, if the host draws one. */
function promptCard(doc, viewport) {
  const cards = doc.querySelectorAll(
    '[data-testid="permission-prompt-card"], .question-prompt-card',
  );
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 20) continue;
    if (rect.bottom < viewport.top || rect.top > viewport.bottom) continue;
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      center: (rect.top + rect.bottom) / 2,
    };
  }
  return null;
}

/** A point inside the composer field, where the draft is being held. */
function composerField(doc) {
  const panel =
    doc.querySelector('[data-testid="composer-panel"]') ??
    doc.querySelector(".composer-card");
  if (!panel) return null;
  const rect = panel.getBoundingClientRect();
  if (rect.width < 60 || rect.height < 20) return null;
  return { x: rect.left + rect.width * 0.5, y: rect.top + Math.min(48, rect.height * 0.3) };
}

function readStatus(coddy) {
  try {
    const status = coddy.chat?.status?.();
    if (!status) return { ...EMPTY_STATUS };
    return {
      turnActive: status.turnActive === true,
      activity: typeof status.activity === "string" ? status.activity : "",
      permissionPending: status.permissionPending === true,
      questionPending: status.questionPending === true,
    };
  } catch {
    return { ...EMPTY_STATUS };
  }
}

function composerDraft(coddy) {
  try {
    return String(coddy.composer?.getText?.() ?? "");
  } catch {
    return "";
  }
}

function scrollMetrics(scroll, win) {
  if (scroll && scroll.scrollHeight > scroll.clientHeight + 4) {
    return {
      scrollHeight: scroll.scrollHeight,
      clientHeight: scroll.clientHeight,
      scrollTop: scroll.scrollTop,
    };
  }
  const doc = scroll?.ownerDocument ?? win.document;
  const root = doc.scrollingElement ?? doc.documentElement;
  return {
    scrollHeight: root.scrollHeight,
    clientHeight: win.innerHeight,
    scrollTop: win.scrollY || root.scrollTop || 0,
  };
}

function mountEye(element, coddy) {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  const root = doc.createElement("div");
  root.className = "se-eye";
  root.hidden = true;
  root.dataset.state = "idle";
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = EYE_MARKUP;
  element.append(root);

  const gazeEl = root.querySelector(".se-gaze");
  const lidsEl = root.querySelector(".se-lids");
  const pupilEl = root.querySelector(".se-pupil");
  const pupilCoreEl = root.querySelector(".se-pupil-core");

  let stopped = false;
  let frame = 0;
  let lastTickAt = 0;
  let measuredAt = 0;
  let dirty = true;
  let target = null;
  let size = EYE_SIZE;
  let pose = { x: 0, y: 0 };
  let box = null;
  let boxTarget = null;
  let pointer = null;
  let state = "idle";
  let pupilRx = pupilRadiusFor("idle");
  let nextBlinkAt = 0;
  let blinkStart = 0;

  const markDirty = () => {
    dirty = true;
  };
  const onPointerMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    dirty = true;
  };
  const onPointerLeave = () => {
    pointer = null;
    dirty = true;
  };

  function measure(now) {
    measuredAt = now;
    dirty = false;
    const scroll =
      doc.querySelector("#messages.chat-scroll") ??
      doc.querySelector(".chat-scroll");
    const inner = doc.querySelector(".messages-inner");
    const viewport = scroll?.getBoundingClientRect();
    if (!scroll || !inner || !viewport || viewport.width < 120 || viewport.height < 120) {
      target = null;
      root.hidden = true;
      return;
    }

    const status = readStatus(coddy);
    const nextState = eyeStateFor({
      ...status,
      atBottom: isAtBottom(scrollMetrics(scroll, win)),
      draft: composerDraft(coddy),
    });
    const pointerLine =
      pointer &&
      pointer.x >= viewport.left &&
      pointer.x <= viewport.right &&
      pointer.y >= viewport.top &&
      pointer.y <= viewport.bottom
        ? pointer
        : null;
    const watchingNewest =
      nextState === "writing" ||
      nextState === "working" ||
      nextState === "demand" ||
      nextState === "searching";
    const pointerReading = nextState === "idle" && pointerLine !== null;
    const anchorY = pointerReading
      ? pointerLine.y
      : nextState === "summoned"
        ? viewport.bottom
        : anchorYFor(viewport, watchingNewest);

    const card = nextState === "demand" ? promptCard(doc, viewport) : null;
    const line = card ? null : watchedLine(inner, viewport, anchorY, doc);
    const watchedCenter = card ? card.center : line ? line.center : null;
    const placeCenter =
      nextState === "summoned"
        ? viewport.bottom
        : watchedCenter === null
          ? null
          : watchedCenter - LINE_HOVER_PX;

    size = viewport.width < NARROW_WIDTH ? EYE_SIZE_NARROW : EYE_SIZE;
    const column = inner.getBoundingClientRect();
    const place = eyePlacement({
      size,
      gap: MARGIN_PX,
      viewWidth: win.innerWidth,
      viewHeight: win.innerHeight,
      columnRight: column.right,
      columnTop: viewport.top,
      columnBottom: viewport.bottom,
      lineCenter: placeCenter,
    });

    root.hidden = false;
    if (state !== nextState) {
      state = nextState;
      root.dataset.state = nextState;
    }
    root.style.width = `${size}px`;
    root.style.height = `${size}px`;
    boxTarget = { x: place.x, y: place.y };
    if (!box) {
      box = { ...boxTarget };
      root.style.left = `${box.x.toFixed(1)}px`;
      root.style.top = `${box.y.toFixed(1)}px`;
    }

    const center = { x: place.x + size / 2, y: place.y + size / 2 };
    let point = null;
    if (nextState === "searching") {
      // The newest line is out of sight: the Eye sweeps from side to side.
      target = { x: searchOffset(now), y: 3.5 };
      return;
    }
    if (nextState === "demand" && card) {
      point = { x: card.right, y: card.center };
    } else if (nextState === "summoned") {
      point = composerField(doc);
    } else if (pointerReading) {
      point = { x: pointerLine.x, y: pointerLine.y };
    } else if (line) {
      point = lineTarget(line);
      if (point && nextState === "idle") {
        // The resting Eye reads along the line instead of staring at its end.
        point = {
          x: line.left + scanFraction(now) * Math.max(0, line.right - line.left),
          y: point.y,
        };
      }
    }
    target = point ? gazeOffset(center, point, MAX_GAZE_X, MAX_GAZE_Y) : null;
  }

  function tick(now) {
    if (stopped) return;
    frame = win.requestAnimationFrame(tick);
    if (dirty && now - measuredAt >= RELAYOUT_MS) measure(now);

    const delta = lastTickAt ? now - lastTickAt : 16;
    lastTickAt = now;

    if (box && boxTarget) {
      const nextX = approach(box.x, boxTarget.x, delta, BOX_HALF_LIFE_MS);
      const nextY = approach(box.y, boxTarget.y, delta, BOX_HALF_LIFE_MS);
      if (Math.abs(nextX - box.x) > 0.2 || Math.abs(nextY - box.y) > 0.2) {
        box.x = nextX;
        box.y = nextY;
        root.style.left = `${box.x.toFixed(1)}px`;
        root.style.top = `${box.y.toFixed(1)}px`;
      }
    }

    const goal = target ?? driftOffset(now);
    pose = {
      x: approach(pose.x, goal.x, delta),
      y: approach(pose.y, goal.y, delta),
    };
    gazeEl.setAttribute(
      "transform",
      `translate(${pose.x.toFixed(2)} ${pose.y.toFixed(2)})`,
    );

    const nextRx = approach(pupilRx, pupilRadiusFor(state), delta, PUPIL_HALF_LIFE_MS);
    if (Math.abs(nextRx - pupilRx) > 0.02) {
      pupilRx = nextRx;
      pupilEl.setAttribute("rx", pupilRx.toFixed(2));
      pupilCoreEl.setAttribute("rx", (pupilRx * 0.45).toFixed(2));
    }

    if (blinkAllowed(state)) {
      if (now >= nextBlinkAt) {
        blinkStart = now;
        nextBlinkAt =
          now + BLINK_MIN_GAP_MS + Math.random() * (BLINK_MAX_GAP_MS - BLINK_MIN_GAP_MS);
      }
      const blink = blinkStart ? blinkAmount(now - blinkStart) : 0;
      if (blink > 0) {
        const scaleY = 1 - 0.93 * blink;
        lidsEl.setAttribute(
          "transform",
          `translate(${LID_CENTER.x} ${LID_CENTER.y}) scale(1 ${scaleY.toFixed(3)}) translate(-${LID_CENTER.x} -${LID_CENTER.y})`,
        );
      } else {
        lidsEl.removeAttribute("transform");
      }
    } else {
      blinkStart = 0;
      nextBlinkAt = Math.max(nextBlinkAt, now + BLINK_MIN_GAP_MS);
      lidsEl.removeAttribute("transform");
    }
  }

  const observer = new win.MutationObserver(markDirty);
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  doc.addEventListener("scroll", markDirty, true);
  doc.addEventListener("pointermove", onPointerMove, { passive: true });
  doc.addEventListener("pointerleave", onPointerLeave, { passive: true });
  doc.addEventListener("pointercancel", onPointerLeave, { passive: true });
  win.addEventListener("resize", markDirty);

  const stops = [];
  const subscribe = (register, ...args) => {
    try {
      const handle = register?.(...args);
      if (handle && typeof handle.remove === "function") stops.push(handle);
    } catch {
      /* an event the host no longer offers is not worth failing activation for */
    }
  };
  subscribe((listener) => coddy.chat.onStatusChange(listener), markDirty);
  subscribe((listener) => coddy.composer.onDraftChange(listener), markDirty);
  subscribe((type, listener) => coddy.events.on(type, listener), "tabChanged", markDirty);
  subscribe((type, listener) => coddy.events.on(type, listener), "turnEnded", markDirty);
  subscribe(
    (type, listener) => coddy.events.on(type, listener),
    "surfaceChanged",
    markDirty,
  );

  measure(win.performance?.now?.() ?? 0);
  nextBlinkAt = (win.performance?.now?.() ?? 0) + BLINK_MIN_GAP_MS;
  frame = win.requestAnimationFrame(tick);

  return () => {
    stopped = true;
    win.cancelAnimationFrame(frame);
    observer.disconnect();
    doc.removeEventListener("scroll", markDirty, true);
    doc.removeEventListener("pointermove", onPointerMove);
    doc.removeEventListener("pointerleave", onPointerLeave);
    doc.removeEventListener("pointercancel", onPointerLeave);
    win.removeEventListener("resize", markDirty);
    for (const handle of stops) handle.remove();
    root.remove();
  };
}

export function activate(coddy) {
  if (typeof document === "undefined" || !document.body) return () => {};
  const overlay = coddy.ui.openOverlay({
    id: "eye",
    mount: (element) => mountEye(element, coddy),
  });
  return () => overlay.remove();
}
