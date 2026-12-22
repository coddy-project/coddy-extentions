/* Eye of Sauron extension: a pixel-art lidless eye that watches a chat
   session. The session's state becomes the Eye's manners: it half-sleeps and
   blinks while the chat is quiet, scans the line being read, locks on the
   writing tip while an answer streams, watches the tower's work while a turn
   runs, searches when the newest line is out of sight, burns for a pending
   decision and turns to the composer while a draft is held.
   The eye is drawn as pixels on a 28x28 grid (a canvas, crisp edges, no
   smoothing) and animated per frame: flames flicker, the Eye blinks, the
   pupil widens and the gaze snaps cell by cell. Prefix `se-` keeps clear of
   host classes; the eye is decorative and takes no clicks. */

const EYE_SIZE = 112;
const EYE_SIZE_NARROW = 48;
const NARROW_WIDTH = 640;
const MARGIN_PX = 16;
const RELAYOUT_MS = 120;
const SCROLL_RELAYOUT_MS = 48;
const SCROLL_FAST_MS = 220;
const GAZE_HALF_LIFE_MS = 110;
const BOX_HALF_LIFE_MS = 150;
const PUPIL_HALF_LIFE_MS = 120;
const BRISK_HALF_LIFE_MS = 60;
const DART_HALF_LIFE_MS = 45;
const LINE_HOVER_PX = 22;
const READING_ANCHOR = 0.42;
const WRITING_ANCHOR_PAD = 26;
const BOTTOM_SLACK_PX = 48;
const SEARCH_SWEEP_PERIOD_MS = 220;
const SEARCH_SWEEP_CELLS = 3.2;
const SCAN_PERIOD_MS = 1500;
/** With the pointer on a text line the spotlight darts along that line in
 *  a fast round trip instead of the slow 7s sweep on a thought row. */
const SPOT_FAST_SWEEP_MS = 620;
/** After two fast readings of the hovered line the darting stops, so it does
 *  not wear the reader out, and the Eye only keeps pulsing its halo. */
const DART_BURSTS = 2;
const DART_BURST_MS = SPOT_FAST_SWEEP_MS * DART_BURSTS;
const SETTLED_PULSE_MS = 380;
/** After the burst the ray fades out over this stretch and disappears; the
 *  Eye keeps looking at the line and pulsing without it. */
const RAY_FADE_MS = 260;
/** How long a tap on the text keeps the Eye focused: a touch screen has no
 *  pointer that stays, so a tap holds a pointer spot through the burst and
 *  its fade and lets go after this stretch. */
export const TAP_FOCUS_MS = 2600;
/** How far, in gaze cells, the focused pupil slides with the darting spot:
 *  it stays aimed at the text and swings along the line with the ray. */
const DART_SWING_X = 2.4;
const DART_SWING_Y = 0.8;
const BLINK_DURATION_MS = 190;
const BLINK_MIN_GAP_MS = 4200;
const BLINK_MAX_GAP_MS = 9000;
const ROW_SCAN_LIMIT = 8;
const TEXT_NODE_LIMIT = 400;

/* ---------- the pixel sprite ---------- */

export const EYE_COLS = 28;
export const EYE_ROWS = 28;

/** One palette for the whole sprite: the socket, the burning iris, the dark
 *  slit pupil and four dithered halo shades. `rgba` entries carry the halo. */
export const EYE_PALETTE = [
  "", // 0 empty
  "#120303", // 1 socket void
  "#2a0a06", // 2 socket shade
  "#5a1404", // 3 lid dark
  "#9c2a06", // 4 lid
  "#d9500c", // 5 lid hot
  "#8f1c00", // 6 iris rim
  "#ff6a00", // 7 iris outer
  "#ffab24", // 8 iris mid
  "#ffd766", // 9 iris core
  "#fff3b8", // 10 iris glow
  "#080101", // 11 pupil
  "#fffbe0", // 12 spark
  "rgba(255,86,0,0.16)", // 13 halo dim
  "rgba(255,110,10,0.28)", // 14 halo mid
  "rgba(255,150,40,0.42)", // 15 halo hot
  "rgba(255,60,0,0.46)", // 16 halo demand
];

export const EYE_COLORS = Object.freeze({
  empty: 0,
  void: 1,
  shade: 2,
  lidDark: 3,
  lid: 4,
  lidHot: 5,
  rim: 6,
  outer: 7,
  mid: 8,
  core: 9,
  glow: 10,
  pupil: 11,
  spark: 12,
  haloDim: 13,
  haloMid: 14,
  haloHot: 15,
  haloDemand: 16,
});

/** Gaze travel across the socket, in sprite cells. */
const MAX_GAZE_X = 4;
const MAX_GAZE_Y = 2.4;

/** Pupil half-width per state, in sprite cells: the slit widens as the Eye
 *  fixes on one thing. The half-height stays long and narrow. */
const PUPIL_RX = {
  idle: 1.0,
  summoned: 1.3,
  working: 1.2,
  writing: 1.55,
  demand: 2.5,
  searching: 1.1,
};
const PUPIL_RY = 5.0;

/** Socket geometry in cell coordinates: an almond 24 cells wide, 16 high. */
const EYE_CX = 14;
const EYE_CY = 16;
const HALF_W = 12;
const HALF_H = 8;

/** Flame height and flicker step per state. */
const FLAMES = {
  idle: { height: 2, stepMs: 170 },
  summoned: { height: 3, stepMs: 130 },
  working: { height: 3, stepMs: 110 },
  writing: { height: 4, stepMs: 75 },
  searching: { height: 2, stepMs: 140 },
  demand: { height: 5, stepMs: 60 },
};

/** Halo shade per state. */
const HALO = {
  idle: "haloDim",
  summoned: "haloMid",
  working: "haloMid",
  writing: "haloHot",
  searching: "haloDim",
  demand: "haloDemand",
};

/** Gaze rays: a marching staircase of RAY_CELL_PX squares from the Eye to
 *  each transcript row the agent is busy in. */
const RAY_CELL_PX = 4;
const RAY_DASH = 3;
const RAY_GAP = 3;
const RAY_STEP_MS = 110;
const RAY_ROW_LIMIT = 3;
const RAY_ROW_INSET_PX = 22;
const RAY_MAX_CELLS = 600;
const RAY_COLORS = [EYE_PALETTE[10], EYE_PALETTE[8], EYE_PALETTE[7]];

/** Spotlight: one beam on the newest busy row the agent works in, sweeping
 *  its text slowly from start to end and back while a lit patch follows the
 *  moving aim and washes the letters under it. */
const SPOT_SWEEP_MS = 7000;
const SPOT_INSET_PX = 12;
const SPOT_HALF_W = 24;
const SPOT_BEAM_DASH = 4;
const SPOT_BEAM_GAP = 2;
const SPOT_COLOR = "rgba(255, 231, 160, 0.62)";
const SPOT_EDGE_COLOR = "rgba(255, 209, 110, 0.34)";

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

/** Gaze offset in sprite cells: the direction from the eye to the target,
 *  clamped to an ellipse and saturating with distance so a line close to the
 *  eye still moves the pupil. */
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
export function driftOffset(timeMs, maxX = 1, maxY = 0.8) {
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

/** Extra pupil width while the Eye is excited by a pointer on the text. */
const PUPIL_FOCUS_BONUS = 0.7;

/** Pupil half-width for a state, in sprite cells. An excited Eye, with the
 *  pointer on the text, opens its slit a little wider. */
export function pupilRadiusFor(state, focus = false) {
  const base = Number.isFinite(PUPIL_RX[state]) ? PUPIL_RX[state] : PUPIL_RX.idle;
  return focus ? base + PUPIL_FOCUS_BONUS : base;
}

/** In a light theme the Eye of Sauron is powerless: it sleeps through the
 *  day as a closed, still, dim sprite and watches nothing - no gaze, no
 *  ray, no pulse, no blink. A dark theme wakes it. */
export function themeDormant(theme) {
  const mode = typeof theme === "string" ? theme : theme?.mode;
  return String(mode ?? "").trim().toLowerCase() === "light";
}

/** Host surfaces that open over the conversation: drawers (settings, history,
 *  scheduler, docs), dialogs and sheets, menus and their backdrops. The
 *  extension overlay layer sits above them, so the Eye steps out of sight
 *  while one of these is open instead of drawing over it. */
export const OVERLAY_SELECTORS = [
  '[data-testid="settings-screen"]',
  '[data-testid="sessions"]',
  '[data-testid="scheduler-drawer"]',
  ".settings-dock-cluster",
  ".scheduler-dock-cluster",
  ".docs-dock-cluster",
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[role="menu"]',
  "dialog[open]",
  ".mode-menu-backdrop",
  ".slash-sheet-backdrop",
  ".confirm-dialog-backdrop",
  ".docs-lightbox",
];

/** Whether an element is actually on screen (not hidden by attribute, inline
 *  style or a hidden ancestor). Closed drawers and dialogs that stay in the
 *  DOM do not count. */
function hostShown(el) {
  if (!el || el.hidden === true) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest("[hidden]")) return false;
  const win = el.ownerDocument?.defaultView;
  const style = win?.getComputedStyle?.(el);
  if (style && (style.display === "none" || style.visibility === "hidden")) {
    return false;
  }
  return true;
}

/** True while any host drawer, dialog, sheet or menu is open over the chat. */
export function hostOverlayOpen(doc) {
  if (!doc?.querySelectorAll) return false;
  for (const selector of OVERLAY_SELECTORS) {
    for (const el of doc.querySelectorAll(selector)) {
      if (hostShown(el)) return true;
    }
  }
  return false;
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

/** The excited sweep on the hovered line: the same triangle wave as the
 *  spotlight, over the much shorter fast period. */
export function dartSweep(timeMs, periodMs = SPOT_FAST_SWEEP_MS) {
  return spotlightSweep(timeMs, periodMs);
}

/** What the excited Eye does `elapsedMs` after the pointer landed on a line:
 *  a burst of whole fast sweeps (`settled: false`) and then rest at the
 *  line's start (`settled: true`, fraction 0) while the glow keeps pulsing. */
export function dartPhase(
  elapsedMs,
  burstMs = DART_BURST_MS,
  sweepMs = SPOT_FAST_SWEEP_MS,
) {
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  const span = Math.max(1, Number(burstMs) || DART_BURST_MS);
  return {
    settled: elapsed >= span,
    fraction: spotlightSweep(Math.min(elapsed, span), sweepMs),
  };
}

/** How opaque the ray is `elapsedMs` after the pointer landed on a line: 1
 *  through the burst, then fading to 0 over `fadeMs` once it has settled. */
export function dartFade(
  elapsedMs,
  burstMs = DART_BURST_MS,
  fadeMs = RAY_FADE_MS,
) {
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  const span = Math.max(0, Number(burstMs) || DART_BURST_MS);
  const fade = Math.max(1, Number(fadeMs) || RAY_FADE_MS);
  const after = elapsed - span;
  if (after <= 0) return 1;
  if (after >= fade) return 0;
  return 1 - after / fade;
}

/** Whether a tap's held pointer spot is still alive at `nowMs` (until 0
 *  means no tap is held: mouse hover keeps its own pointer). */
export function tapFocusHeld(untilMs, nowMs) {
  const until = Number(untilMs) || 0;
  return until > 0 && Number(nowMs) < until;
}

/** The gaze of the focused Eye on the hovered line: it looks at the lit spot
 *  (`base`, the gaze offset toward it) and slides with the darting ray, a bit
 *  further along the line at fraction 1 than at 0, clamped to the gaze range.
 *  The slide keeps the pupil on the text's side of the socket. */
export function dartLook(
  fraction,
  base,
  maxX = MAX_GAZE_X,
  maxY = MAX_GAZE_Y,
) {
  const side = Math.min(1, Math.max(0, Number(fraction) || 0)) - 0.5;
  const x = (Number(base?.x) || 0) + side * DART_SWING_X;
  const y = (Number(base?.y) || 0) + side * DART_SWING_Y;
  return {
    x: Math.max(-Number(maxX), Math.min(Number(maxX), x)),
    y: Math.max(-Number(maxY), Math.min(Number(maxY), y)),
  };
}

/* ---------- the Eye cursor ---------- */

export const CURSOR_COLS = 20;
export const CURSOR_ROWS = 22;
/** The hotspot is the arrow's tip: the top-left corner of its wedge. */
export const CURSOR_HOTSPOT = Object.freeze({ x: 1, y: 1 });

const CURSOR_COLORS = {
  outline: "rgb(42,10,6)",
  core: "rgb(255,215,102)",
  mid: "rgb(255,171,36)",
  iris: "rgb(255,106,0)",
  deep: "rgb(179,39,0)",
  pupil: "rgb(8,1,1)",
  spark: "rgb(255,251,224)",
  haloCalm: ["rgba(255,106,0,0.28)", "rgba(255,170,40,0.15)"],
  haloHot: ["rgba(255,140,30,0.45)", "rgba(255,190,60,0.25)"],
};

/** The Eye cursor sprite: an arrow pointing up-left whose head is the burning
 *  iris with a slit pupil, a spark and a dithered halo, and whose tail is a
 *  dashed ray. `excited` widens the slit and brightens the halo for the
 *  pointer over controls. Returns `{ x, y, color }` cells in CSS colours. */
export function cursorPixels(excited = false) {
  const cols = CURSOR_COLS;
  const rows = CURSOR_ROWS;
  const head = { x: 5.2, y: 7.2, slitX: excited ? 1.8 : 1.35, slitY: 3.6 };
  const halo = excited ? CURSOR_COLORS.haloHot : CURSOR_COLORS.haloCalm;
  const filled = (x, y) => {
    if (x < 1 || x >= cols - 1 || y < 1 || y >= rows - 1) return false;
    if (y <= 11) return x <= y; // head: a wedge from the tip (1,1)
    if (y <= 19) {
      const start = 3 + (y - 12); // tail: a three-cell diagonal ray
      return x >= start && x < start + 3;
    }
    return false;
  };
  const near = (x, y, reach) => {
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (Math.abs(dx) + Math.abs(dy) <= reach && filled(x + dx, y + dy)) {
          return true;
        }
      }
    }
    return false;
  };
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let color = null;
      if (filled(x, y)) {
        const dx = x + 0.5 - head.x;
        const dy = y + 0.5 - head.y;
        const slit = (dx / head.slitX) ** 2 + (dy / head.slitY) ** 2 <= 1;
        const radius = Math.hypot(dx, dy);
        if (slit) {
          color = CURSOR_COLORS.pupil;
        } else if (x === 3 && y === 4) {
          color = CURSOR_COLORS.spark;
        } else if (y >= 12) {
          // The tail keeps the ray's dashes.
          color =
            (x + y) % 4 < 2 ? CURSOR_COLORS.iris : CURSOR_COLORS.deep;
        } else if (radius <= 2.2) {
          color = CURSOR_COLORS.core;
        } else if (radius <= 3.8) {
          color = CURSOR_COLORS.mid;
        } else if (radius <= 5.4) {
          color = CURSOR_COLORS.iris;
        } else {
          color = CURSOR_COLORS.deep;
        }
      } else if (near(x, y, 1)) {
        color = CURSOR_COLORS.outline;
      } else if (near(x, y, 2)) {
        color = (x + y) % 2 === 0 ? halo[0] : halo[1];
      }
      if (color) cells.push({ x, y, color });
    }
  }
  return cells;
}

/** Horizontal pupil offset, in sprite cells, of a searching Eye: it sweeps
 *  fast from side to side because the line it wants is out of sight. */
export function searchOffset(timeMs, amplitude = SEARCH_SWEEP_CELLS) {
  const period = Math.max(1, SEARCH_SWEEP_PERIOD_MS);
  return Math.sin((Number(timeMs) || 0) / period) * Number(amplitude);
}

/** Whether a transcript row id names one of the agent's thought rows: its
 *  reasoning (`th_`), a tool call (`tc_`), a compaction (`cmp_`) or a goal
 *  turn (`goal_`). Plan cards, generation summaries and the todo list are
 *  not thoughts. */
export function isActivityRowId(id) {
  return /^(th_|tc_|cmp_|goal_)/.test(String(id ?? ""));
}

/** Whether a transcript row id opens a turn of the user: a prompt (`u_`) or
 *  a background wake (`wake_`). Rows above the last of these belong to an
 *  earlier turn and are never the spotlight's target. */
export function isTurnStartRowId(id) {
  return /^(u_|wake_)/.test(String(id ?? ""));
}

/** For row ids in document order: which of them sit after the last turn of
 *  the user (`u_` or `wake_`). Every row before it, and every row when the
 *  transcript has no turn start in view, is false. */
export function turnActivityFlags(ids) {
  const list = Array.from(ids ?? [], (id) => String(id ?? ""));
  let boundary = -1;
  list.forEach((id, index) => {
    if (isTurnStartRowId(id)) boundary = index;
  });
  return list.map((_, index) => boundary >= 0 && index > boundary);
}

/** The vertical band of the scroller the reader actually sees: below a
 *  sticky chat header and above the composer bar when either overlaps the
 *  scroller. */
export function visibleBand(scrollRect, overlays = {}) {
  const top = Number(scrollRect?.top) || 0;
  const bottom = Number.isFinite(Number(scrollRect?.bottom))
    ? Number(scrollRect.bottom)
    : top + Math.max(0, Number(scrollRect?.height) || 0);
  let lo = top;
  let hi = bottom;
  const headerBottom = Number(overlays?.headerBottom);
  if (Number.isFinite(headerBottom) && headerBottom > lo && headerBottom < hi) {
    lo = headerBottom;
  }
  const composerTop = Number(overlays?.composerTop);
  if (Number.isFinite(composerTop) && composerTop > lo && composerTop < hi) {
    hi = Math.min(hi, composerTop);
  }
  return { top: lo, bottom: hi, height: Math.max(0, hi - lo) };
}

/** Clips a rect vertically to a visible band `[top, bottom]`, or null when
 *  nothing of it is left in sight. */
export function clipRectToBand(rect, top, bottom) {
  const left = Number(rect?.left);
  const right = Number(rect?.right);
  const rTop = Number(rect?.top);
  const rBottom = Number(rect?.bottom);
  if (![left, right, rTop, rBottom].every(Number.isFinite)) return null;
  const lo = Math.max(rTop, Number(top));
  const hi = Math.min(rBottom, Number(bottom));
  const width = right - left;
  const height = hi - lo;
  if (!(width >= 1 && height >= 1)) return null;
  return {
    left,
    right,
    top: lo,
    bottom: hi,
    width,
    height,
    center: (lo + hi) / 2,
  };
}

/** Clips a rendered line to the text column horizontally and to the visible
 *  band vertically, returning null when nothing of it is inside. A line the
 *  host clips with ellipsis or its own horizontal scroll (a long command, a
 *  wide code row) still reports its full text rect far past the column, and
 *  without this the ray would aim outside the text - even past the Eye. */
export function clampLineToColumn(line, left, right, top, bottom) {
  const l = Number(line?.left);
  const r = Number(line?.right);
  const t = Number(line?.top);
  const b = Number(line?.bottom);
  if (![l, r, t, b].every(Number.isFinite)) return null;
  const lo = Math.max(l, Number(left));
  const hi = Math.min(r, Number(right));
  const loY = Math.max(t, Number(top));
  const hiY = Math.min(b, Number(bottom));
  const width = hi - lo;
  const height = hiY - loY;
  if (!(width >= 1 && height >= 1)) return null;
  return {
    left: lo,
    right: hi,
    top: loY,
    bottom: hiY,
    width,
    height,
    center: (loY + hiY) / 2,
  };
}

/** Whether the pointer rests on the transcript text: inside the visible
 *  band and within the message column, neither in the margin nor over the
 *  composer or the header. */
export function pointerOverText(pointer, band, column) {
  if (!pointer || !band || !column) return false;
  return (
    pointer.x >= Number(column.left) &&
    pointer.x <= Number(column.right) &&
    pointer.y >= Number(band.top) &&
    pointer.y <= Number(band.bottom)
  );
}

/** Whether a tool row reports that it is still running. */
export function isLiveToolStatus(status) {
  return /^(pending|in_progress|running)$/.test(
    String(status ?? "").trim().toLowerCase(),
  );
}

/** The visible activity rows of the transcript, newest (lowest) first, capped
 *  at `limit`. Rows are `{ id, rect }` entries in viewport coordinates. */
export function activityRayRows(rows, viewport, limit = RAY_ROW_LIMIT) {
  const top = Number(viewport?.top) || 0;
  const bottom = Number.isFinite(Number(viewport?.bottom))
    ? Number(viewport.bottom)
    : top + Math.max(0, Number(viewport?.height) || 0);
  const cap = Math.max(1, Math.round(Number(limit) || RAY_ROW_LIMIT));
  const picked = [];
  for (const entry of rows ?? []) {
    // A row from the DOM carries its own `activity` flag, which already
    // respects the last user prompt and the collapsed state; a bare `{ id }`
    // entry falls back to the id alone.
    const allowed =
      entry?.activity === undefined
        ? isActivityRowId(entry?.id)
        : entry.activity === true;
    if (!allowed) continue;
    const rect = entry?.rect;
    if (!rect) continue;
    if (!(rect.width >= 1 && rect.height >= 1)) continue;
    if (rect.bottom < top || rect.top > bottom) continue;
    picked.push({ id: String(entry.id), rect });
  }
  picked.sort((a, b) => b.rect.bottom - a.rect.bottom);
  return picked.slice(0, cap);
}

/** Whether a row element is one of the agent's thought notices the Eye may
 *  read: a thinking or tool row that is collapsed. An expanded row, a plan
 *  card, a generation summary, the live status line and the todo list are
 *  never read. */
function isActivityElement(element, id) {
  if (!element) return false;
  const thought =
    element.classList?.contains?.("thinking-row") === true ||
    isActivityRowId(id);
  if (!thought) return false;
  const details = element.querySelector?.(
    ".thinking-details, details.thinking-details, details",
  );
  return details == null || details.open !== true;
}

/** The point of a row a ray lands on, in viewport pixels: near its text
 *  start, at mid-height. */
export function rowRayPoint(rect, inset = RAY_ROW_INSET_PX) {
  const left = Number(rect?.left);
  const width = Number(rect?.width);
  const top = Number(rect?.top);
  const height = Number(rect?.height);
  if (![left, width, top, height].every(Number.isFinite)) return null;
  return {
    x: left + Math.min(Math.max(0, Number(inset) || 0), Math.max(0, width * 0.3)),
    y: top + height / 2,
  };
}

/** One gaze ray as pixel cells: a Bresenham staircase of `cell`-sized
 *  squares from `from` to `to`, lit in runs of `dash` cells with `gap` dark
 *  cells between them, shifted by `phase` so the dashes march. Returns the
 *  lit cells (viewport pixels of each cell's top-left corner, plus `t`, the
 *  step index) and `steps`, the number of cells the line crosses. */
export function rayCells(from, to, options = {}) {
  const cell = Math.max(1, Number(options.cell) || RAY_CELL_PX);
  const dash = Math.max(1, Math.round(Number(options.dash) || RAY_DASH));
  const gap = Math.max(0, Math.round(Number(options.gap ?? RAY_GAP)));
  const phase = Math.round(Number(options.phase) || 0);
  const limit = Math.max(1, Math.round(Number(options.limit) || RAY_MAX_CELLS));
  const fx = Number(from?.x);
  const fy = Number(from?.y);
  const tx = Number(to?.x);
  const ty = Number(to?.y);
  if (![fx, fy, tx, ty].every(Number.isFinite)) return { cells: [], steps: 0 };
  let cx = Math.floor(fx / cell);
  let cy = Math.floor(fy / cell);
  const ex = Math.floor(tx / cell);
  const ey = Math.floor(ty / cell);
  const dx = Math.abs(ex - cx);
  const dy = Math.abs(ey - cy);
  const sx = cx < ex ? 1 : -1;
  const sy = cy < ey ? 1 : -1;
  let err = dx - dy;
  const period = dash + gap;
  const cells = [];
  let steps = 0;
  for (let index = 0; index < limit; index++) {
    // The dashes march away from `from`, so light leaves the Eye and never
    // travels back into it.
    const lit = (((index - phase) % period) + period) % period < dash;
    if (lit) cells.push({ x: cx * cell, y: cy * cell, t: index });
    steps++;
    if (cx === ex && cy === ey) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return { cells, steps };
}

/** Where the spotlight is along the row it sweeps: a triangle wave, 0 at the
 *  start of the line, 1 at its end, and back. */
export function spotlightSweep(timeMs, periodMs = SPOT_SWEEP_MS) {
  const period = Math.max(1, Number(periodMs) || SPOT_SWEEP_MS);
  const turns = (Number(timeMs) || 0) / period;
  const phase = turns - Math.floor(turns);
  return 1 - Math.abs(2 * phase - 1);
}

/** The point on a row the spotlight lights at `fraction` of its sweep. */
export function spotlightPoint(rect, fraction, inset = SPOT_INSET_PX) {
  const left = Number(rect?.left);
  const right = Number.isFinite(Number(rect?.right))
    ? Number(rect.right)
    : left + Number(rect?.width);
  const top = Number(rect?.top);
  const height = Number(rect?.height);
  if (![left, right, top, height].every(Number.isFinite)) return null;
  const pad = Math.min(Math.max(0, Number(inset) || 0), Math.max(0, right - left) / 2);
  const from = left + pad;
  const to = right - pad;
  const clamped = Math.min(1, Math.max(0, Number(fraction) || 0));
  return { x: from + (to - from) * clamped, y: top + height / 2 };
}

const CLAMP = (value, low, high) =>
  value < low ? low : value > high ? high : value;

/** The vertical half-height of the open socket at cell column `x`. */
function socketHeight(x) {
  const dx = (x + 0.5 - EYE_CX) / HALF_W;
  if (dx <= -1 || dx >= 1) return 0;
  return HALF_H * (1 - dx * dx);
}

/** Draws the flickering flames above the lids into an empty grid. An excited
 *  Eye (`focus`) burns a step faster and one row taller. */
function drawFlames(grid, state, timeMs, focus) {
  const spec = FLAMES[state] ?? FLAMES.idle;
  const stepMs = focus ? Math.max(28, spec.stepMs * 0.45) : spec.stepMs;
  const step = Math.floor((Number(timeMs) || 0) / stepMs);
  const lift = focus ? 1 : 0;
  const tongues = [
    { x: 7, lift: 0 },
    { x: 13, lift: 1 },
    { x: 19, lift: 0 },
  ];
  tongues.forEach((tongue, index) => {
    const height = spec.height + tongue.lift + lift;
    const top = Math.floor(EYE_CY - socketHeight(tongue.x)) - 1;
    for (let j = 0; j < height; j++) {
      const wobble = ((step + index * 2 + j) % 4) - 1;
      const col = tongue.x + Math.round((wobble * (j + 1)) / 3);
      const row = top - j;
      if (col < 0 || col >= EYE_COLS || row < 0 || row >= EYE_ROWS) continue;
      const at = row * EYE_COLS + col;
      if (grid[at] !== EYE_COLORS.empty) continue;
      grid[at] =
        j === height - 1
          ? EYE_COLORS.glow
          : j === 0
            ? EYE_COLORS.outer
            : j < height - 2
              ? EYE_COLORS.mid
              : EYE_COLORS.core;
    }
  });
}

/** One frame of the pixel Eye as a grid of palette indices (0 = empty).
 *  Pure and deterministic: the same input always draws the same frame.
 *  - `gazeX`/`gazeY`: where the iris looks, in cells (snapped to the grid);
 *  - `pupilRx`: pupil half-width in cells (the slit widens with attention);
 *  - `blink`: 0 open .. 1 shut;
 *  - `timeMs`: drives the flame flicker, one step per state interval. */
export function pixelEye(input = {}) {
  const state = String(input?.state ?? "idle");
  const asleep = input?.asleep === true;
  const focus = !asleep && input?.focus === true;
  const settled = input?.settled === true;
  const gazeX = asleep
    ? 0
    : CLAMP(Number(input?.gazeX) || 0, -MAX_GAZE_X, MAX_GAZE_X);
  const gazeY = asleep
    ? 0
    : CLAMP(Number(input?.gazeY) || 0, -MAX_GAZE_Y, MAX_GAZE_Y);
  const pupilRx = Math.max(
    0.5,
    Number(input?.pupilRx) || PUPIL_RX.idle,
  );
  const blink = asleep ? 1 : CLAMP(Number(input?.blink) || 0, 0, 1);
  const open = 1 - blink * 0.94;
  // The halo breathes: an excited Eye (pointer on the text) flickers its glow
  // fast, a settled one (after its burst of readings) keeps a slower pulse,
  // a calm one is slowest - always between its state shade and the next one.
  const haloShade = asleep
    ? EYE_COLORS.haloDim
    : EYE_COLORS[HALO[state] ?? "haloDim"];
  const pulseMs = focus ? (settled ? SETTLED_PULSE_MS : 110) : 620;
  const pulse =
    !asleep && Math.floor((Number(input?.timeMs) || 0) / pulseMs) % 2;
  const halo =
    pulse && haloShade < EYE_COLORS.haloDemand ? haloShade + 1 : haloShade;
  const grid = new Uint8Array(EYE_COLS * EYE_ROWS);

  // The iris moves in whole cells, as pixel art does. Cell centres sit at
  // x + 0.5, so an even grid keeps the centre on the boundary of two columns
  // and the slit spans both of them symmetrically.
  const ix = Math.round(EYE_CX + gazeX);
  const iy = Math.round(EYE_CY + gazeY);
  const sparkX = ix - 3;
  const sparkY = iy - 4;

  for (let y = 0; y < EYE_ROWS; y++) {
    for (let x = 0; x < EYE_COLS; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const at = y * EYE_COLS + x;
      const height = socketHeight(x);
      const axial = Math.abs(py - EYE_CY);

      if (height > 0 && axial <= height * open) {
        const ir = Math.hypot(px - ix, py - iy);
        const slit =
          ((px - ix) / pupilRx) ** 2 + ((py - iy) / PUPIL_RY) ** 2 <= 1;
        if (slit) {
          grid[at] = EYE_COLORS.pupil;
        } else if (x === sparkX && y === sparkY && ir > pupilRx) {
          grid[at] = EYE_COLORS.spark;
        } else if (ir <= 2.6) {
          grid[at] = EYE_COLORS.glow;
        } else if (ir <= 4.4) {
          grid[at] = EYE_COLORS.core;
        } else if (ir <= 6.0) {
          grid[at] = EYE_COLORS.mid;
        } else if (ir <= 7.2) {
          grid[at] = EYE_COLORS.outer;
        } else if (ir <= 8.1) {
          grid[at] = EYE_COLORS.rim;
        } else {
          grid[at] = EYE_COLORS.void;
        }
        continue;
      }

      if (height > 0) {
        const beyond = axial - height * open;
        if (beyond <= 1.0) {
          grid[at] = py < EYE_CY ? EYE_COLORS.lidHot : EYE_COLORS.lid;
          continue;
        }
        if (beyond <= 1.9) {
          grid[at] = py < EYE_CY ? EYE_COLORS.lid : EYE_COLORS.lidDark;
          continue;
        }
        if (beyond <= 3.4 && (x + y) % 2 === 0) {
          grid[at] = halo;
          continue;
        }
      } else if (
        Math.abs(px - EYE_CX) <= HALF_W + 2.5 &&
        axial <= HALF_H + 1.2 &&
        (x + y) % 2 === 0
      ) {
        // The dithered halo past the pointed corners of the socket.
        grid[at] = halo;
      }
    }
  }

  if (!asleep) {
    drawFlames(grid, state, Number(input?.timeMs) || 0, focus && !settled);
  }
  return grid;
}

/* ---------- DOM ---------- */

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

/** The transcript rows in view, each with its row id, thought flag and
 *  viewport rect. Only a collapsed thought row that sits after the last
 *  user prompt of the transcript is flagged: the thoughts of an earlier
 *  turn are not the current one. */
function collectRows(inner, viewport) {
  const rows = [];
  const nodes = Array.from(inner.querySelectorAll("[data-row-id]"));
  const ids = nodes.map((row) => row.getAttribute("data-row-id") ?? "");
  const current = turnActivityFlags(ids);
  nodes.forEach((row, index) => {
    const rect = row.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    if (rect.bottom < viewport.top || rect.top > viewport.bottom) return;
    const id = ids[index];
    rows.push({
      row,
      id,
      activity: current[index] === true && isActivityElement(row, id),
      rect: {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  });
  return rows;
}

/** The rendered line nearest `anchorY` among the transcript rows in view. */
function watchedLine(rows, anchorY, doc) {
  const byAnchor = rows
    .map((entry) => ({
      row: entry.row,
      distance: anchorY < entry.rect.top
        ? entry.rect.top - anchorY
        : anchorY > entry.rect.bottom
          ? anchorY - entry.rect.bottom
          : 0,
    }))
    .sort((a, b) => a.distance - b.distance);
  for (const entry of byAnchor.slice(0, ROW_SCAN_LIMIT)) {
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

/** The host theme snapshot, or null when the host does not offer one. */
function readTheme(coddy) {
  try {
    return coddy.theme?.get?.() ?? null;
  } catch {
    return null;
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

/** The vertical band of the scroller the reader can see: below the sticky
 *  chat header and above the composer bar, as the layout draws them. */
function transcriptBand(scrollRect, doc) {
  const header =
    doc.querySelector(".chat-title-column") ?? doc.querySelector(".chat-header");
  let composerTop = Number.NaN;
  for (const sel of [
    ".chat-bottom",
    '[data-testid="composer-panel"]',
    ".composer-card",
  ]) {
    const el = doc.querySelector(sel);
    if (!el) continue;
    const top = el.getBoundingClientRect().top;
    if (!(top > scrollRect.top && top < scrollRect.bottom)) continue;
    composerTop = Number.isFinite(composerTop) ? Math.min(composerTop, top) : top;
  }
  return visibleBand(scrollRect, {
    headerBottom: header?.getBoundingClientRect().bottom,
    composerTop,
  });
}

function mountEye(element, coddy) {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  const root = doc.createElement("div");
  root.className = "se-eye";
  root.hidden = true;
  root.dataset.state = "idle";
  root.dataset.focus = "false";
  root.dataset.dormant = "false";
  root.setAttribute("aria-hidden", "true");
  const canvas = doc.createElement("canvas");
  canvas.className = "se-canvas";
  canvas.setAttribute("aria-hidden", "true");
  root.append(canvas);
  const rays = doc.createElement("canvas");
  rays.className = "se-rays";
  rays.setAttribute("aria-hidden", "true");
  element.append(rays);
  element.append(root);

  let ctx = null;
  let cellPx = 0;
  let rayCtx = null;
  let rayW = 0;
  let rayH = 0;
  let rayDpr = 0;
  let raysLit = false;
  let spot = null;
  let spotStartAt = 0;
  let spotAim = null;
  let rayRect = null;
  let rayAlpha = 1;
  let eyeBox = null;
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
  let pointerUntil = 0;
  let dormant = false;
  let state = "idle";
  let pupilRx = pupilRadiusFor("idle");
  let nextBlinkAt = 0;
  let blinkStart = 0;
  let focused = false;
  let dart = null;
  let scrolledAt = 0;
  let burstStartAt = 0;
  let dartKey = "";
  let focusPhase = "false";

  const markDirty = () => {
    dirty = true;
  };
  const onScroll = () => {
    scrolledAt = win.performance?.now?.() ?? 0;
    dirty = true;
  };
  const onPointerMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    pointerUntil = 0;
    dirty = true;
  };
  // A touch screen has no pointer that stays: a tap holds a spot on the text
  // for TAP_FOCUS_MS so the burst of readings and its fade still play.
  const onPointerDown = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    pointerUntil = (win.performance?.now?.() ?? 0) + TAP_FOCUS_MS;
    dirty = true;
  };
  // A touch pointer is released right after its tap (pointerout/leave), but
  // the tap holds its spot for TAP_FOCUS_MS: a leave while a tap is held does
  // not let go of it. Only a cancel (a scroll taking over) does.
  const onPointerLeave = () => {
    if (pointerUntil) return;
    pointer = null;
    dirty = true;
  };
  const onPointerCancel = () => {
    pointer = null;
    pointerUntil = 0;
    dirty = true;
  };

  /** Sizes the backing store to a whole number of device pixels per cell so
   *  every sprite pixel stays a crisp square whatever the density is. */
  function fitCanvas(sizePx) {
    const dpr = win.devicePixelRatio || 1;
    const next = Math.max(1, Math.round((sizePx * dpr) / EYE_COLS));
    if (next === cellPx) return;
    cellPx = next;
    canvas.width = EYE_COLS * cellPx;
    canvas.height = EYE_ROWS * cellPx;
    ctx = canvas.getContext("2d");
    if (ctx) ctx.imageSmoothingEnabled = false;
  }

  function paint(now, blink, settled) {
    if (!ctx || root.hidden) return;
    const grid = pixelEye({
      state,
      gazeX: pose.x,
      gazeY: pose.y,
      pupilRx,
      blink,
      timeMs: dormant ? 0 : now,
      focus: focused,
      settled: focused && settled,
      asleep: dormant,
    });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let lastColor = -1;
    for (let index = 0; index < grid.length; index++) {
      const cell = grid[index];
      if (!cell) continue;
      if (cell !== lastColor) {
        ctx.fillStyle = EYE_PALETTE[cell] || "#000";
        lastColor = cell;
      }
      const x = index % EYE_COLS;
      const y = (index - x) / EYE_COLS;
      ctx.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
    }
  }

  /** The ray canvas covers the window, so one beam can reach any row. */
  function fitRays() {
    const dpr = win.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(win.innerWidth * dpr));
    const height = Math.max(1, Math.round(win.innerHeight * dpr));
    if (rayCtx && width === rayW && height === rayH && dpr === rayDpr) return;
    rayW = width;
    rayH = height;
    rayDpr = dpr;
    rays.width = width;
    rays.height = height;
    rayCtx = rays.getContext("2d");
    if (rayCtx) rayCtx.imageSmoothingEnabled = false;
  }

  /** Draws the spotlight: one marching beam from the Eye to the moving aim,
   *  and the lit patch that washes the letters under it. */
  function paintRays(now) {
    fitRays();
    if (!rayCtx) return;
    if (!rayRect || !spotAim || !eyeBox || rayAlpha <= 0.02) {
      if (raysLit) {
        rayCtx.clearRect(0, 0, rayW, rayH);
        raysLit = false;
      }
      return;
    }
    const dpr = rayDpr;
    const cell = Math.max(2, Math.round(RAY_CELL_PX * dpr));
    const period = SPOT_BEAM_DASH + SPOT_BEAM_GAP;
    const phase = Math.floor(now / RAY_STEP_MS) % period;
    rayCtx.clearRect(0, 0, rayW, rayH);
    rayCtx.globalAlpha = Math.max(0, Math.min(1, rayAlpha));

    const aim = { x: spotAim.x * dpr, y: spotAim.y * dpr };
    const midX = eyeBox.x * dpr;
    const midY = ((eyeBox.top + eyeBox.bottom) / 2) * dpr;
    const ray = rayCells(
      { x: midX, y: midY },
      aim,
      { cell, dash: SPOT_BEAM_DASH, gap: SPOT_BEAM_GAP, phase },
    );
    const span = Math.max(1, ray.steps - 1);
    let lastColor = "";
    for (const dot of ray.cells) {
      const ratio = dot.t / span;
      const color = RAY_COLORS[ratio < 0.34 ? 0 : ratio < 0.68 ? 1 : 2];
      if (color !== lastColor) {
        rayCtx.fillStyle = color;
        lastColor = color;
      }
      rayCtx.fillRect(dot.x, dot.y, cell, cell);
    }

    // The lit patch: a puddle of warm pixels over the row, full in the middle
    // and dithered at its rim, that the screen blend turns into light on the
    // text underneath.
    const halfW = SPOT_HALF_W * dpr;
    const halfH = Math.max(cell, (rayRect.height / 2) * dpr);
    const left = Math.floor((aim.x - halfW) / cell) * cell;
    const right = Math.ceil((aim.x + halfW) / cell) * cell;
    const top = Math.floor((aim.y - halfH) / cell) * cell;
    const bottom = Math.ceil((aim.y + halfH) / cell) * cell;
    for (let y = top; y < bottom; y += cell) {
      for (let x = left; x < right; x += cell) {
        const dx = Math.abs(x + cell / 2 - aim.x) / halfW;
        const dy = Math.abs(y + cell / 2 - aim.y) / halfH;
        const edge = Math.max(dx, dy);
        if (edge > 1) continue;
        const cellX = Math.floor(x / cell);
        const cellY = Math.floor(y / cell);
        if (edge > 0.7 && (cellX + cellY) % 2) continue;
        rayCtx.fillStyle = edge > 0.55 ? SPOT_EDGE_COLOR : SPOT_COLOR;
        rayCtx.fillRect(x, y, cell, cell);
      }
    }
    rayCtx.globalAlpha = 1;
    raysLit = true;
  }

  function measure(now) {
    measuredAt = now;
    dirty = false;
    // A host drawer, dialog or menu opened over the chat: the overlay layer
    // is above the host's own panels, so the Eye hides rather than draw on
    // top of them.
    if (hostOverlayOpen(doc)) {
      target = null;
      spot = null;
      spotAim = null;
      rayRect = null;
      dart = null;
      focused = false;
      root.hidden = true;
      return;
    }
    const scroll =
      doc.querySelector("#messages.chat-scroll") ??
      doc.querySelector(".chat-scroll");
    const inner = doc.querySelector(".messages-inner");
    const scrollRect = scroll?.getBoundingClientRect();
    const band = scrollRect ? transcriptBand(scrollRect, doc) : null;
    if (!scroll || !inner || !scrollRect || !band || scrollRect.width < 120 || band.height < 120) {
      target = null;
      spot = null;
      spotAim = null;
      rayRect = null;
      dart = null;
      root.hidden = true;
      return;
    }
    // Only the band of the scroller the reader sees counts as the viewport:
    // a row behind the sticky header or the composer bar is out of sight, so
    // neither the eye, the watched line nor the spotlight may go there.
    const viewport = {
      left: scrollRect.left,
      right: scrollRect.right,
      top: band.top,
      bottom: band.bottom,
      width: scrollRect.width,
      height: band.height,
    };

    const status = readStatus(coddy);
    // A light theme leaves the Eye of Sauron powerless: it sleeps (closed,
    // dim, still, watching nothing) until a dark theme wakes it.
    const nextDormant = themeDormant(readTheme(coddy));
    if (nextDormant !== dormant) {
      dormant = nextDormant;
      root.dataset.dormant = dormant ? "true" : "false";
    }
    const rows = collectRows(inner, viewport);
    // The host's turn flag can lag while a tool runs or a notice is already
    // on screen, so live rows count as a running turn as well.
    const activeTurn =
      !dormant &&
      (status.turnActive === true ||
      (status.activity !== "" && status.activity !== "idle") ||
      rows.some(
        (entry) => isLiveToolStatus(entry.row.getAttribute("data-status")),
      ) ||
      inner.querySelector('[data-testid="typing-dots-status"]') !== null);
    const nextState = dormant
      ? "idle"
      : eyeStateFor({
          ...status,
          turnActive: activeTurn,
          atBottom: isAtBottom(scrollMetrics(scroll, win)),
          draft: composerDraft(coddy),
        });
    const pointerLine =
      !dormant &&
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
      nextState === "demand";
    const pointerReading = nextState === "idle" && pointerLine !== null;
    const anchorY = pointerReading
      ? pointerLine.y
      : nextState === "summoned"
        ? viewport.bottom
        : anchorYFor(viewport, watchingNewest);

    const column = inner.getBoundingClientRect();
    const focus = !dormant && pointerOverText(pointer, viewport, column);
    if (focus !== focused) {
      focused = focus;
    }
    // With the pointer on a text line the Eye focuses on that line: its box
    // rides it and the spotlight darts fast along it.
    const dartLine = focused && pointer ? watchedLine(rows, pointer.y, doc) : null;
    dart = dartLine
      ? clampLineToColumn(
          dartLine,
          column.left + 2,
          column.right - 2,
          viewport.top + 2,
          viewport.bottom - 2,
        )
      : null;
    // A new line under the pointer starts a fresh burst of fast readings.
    const dartKeyNext = dart
      ? `${Math.round(dart.left)},${Math.round(dart.right)},${Math.round(dart.center)}`
      : "";
    if (dartKeyNext !== dartKey) {
      dartKey = dartKeyNext;
      burstStartAt = now;
    }

    const card = nextState === "demand" ? promptCard(doc, viewport) : null;
    const rawLine = card ? null : watchedLine(rows, anchorY, doc);
    const line = rawLine
      ? clampLineToColumn(
          rawLine,
          column.left + 2,
          column.right - 2,
          viewport.top + 2,
          viewport.bottom - 2,
        )
      : null;
    const watchedCenter = card ? card.center : line ? line.center : null;
    const focusCenter = dart ? dart.center : watchedCenter;
    const placeCenter =
      nextState === "summoned"
        ? viewport.bottom
        : dormant
          ? viewport.top + viewport.height * READING_ANCHOR
        : focusCenter === null
          ? null
          : focusCenter - LINE_HOVER_PX;

    size = viewport.width < NARROW_WIDTH ? EYE_SIZE_NARROW : EYE_SIZE;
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
    fitCanvas(size);
    boxTarget = { x: place.x, y: place.y };
    if (!box) {
      box = { ...boxTarget };
      root.style.left = `${box.x.toFixed(1)}px`;
      root.style.top = `${box.y.toFixed(1)}px`;
    }

    const center = { x: place.x + size / 2, y: place.y + size / 2 };
    eyeBox = { x: center.x, top: place.y, bottom: place.y + size };
    // Spotlight: while a turn runs, the newest visible collapsed thought row
    // of the agent is the one lit; a new thought takes the light over and
    // the sweep starts again. Scrolled away from the newest line the eye
    // searches instead and lights nothing.
    const busy =
      activeTurn && nextState !== "searching"
        ? activityRayRows(rows, viewport, 1)[0] ?? null
        : null;
    const aimRect = busy
      ? clipRectToBand(busy.rect, viewport.top + 2, viewport.bottom - 2)
      : null;
    if (busy && aimRect) {
      if (!spot || spot.id !== busy.id) spotStartAt = now;
      spot = { id: busy.id, rect: aimRect };
    } else {
      spot = null;
      spotAim = null;
    }
    let point = null;
    if (nextState === "searching") {
      // The newest line is out of sight: the Eye sweeps from side to side.
      target = { x: searchOffset(now), y: 0.9 };
      return;
    }
    if (nextState === "working" && spot) {
      // The Eye looks where the spotlight lands on the busy row.
      point = spotlightPoint(spot.rect, 0.5);
    } else if (nextState === "demand" && card) {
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
    if (pointer && pointerUntil && !tapFocusHeld(pointerUntil, now)) {
      pointer = null;
      pointerUntil = 0;
      dirty = true;
    }
    const scrolling = now - scrolledAt < SCROLL_FAST_MS;
    if (dirty && now - measuredAt >= (scrolling ? SCROLL_RELAYOUT_MS : RELAYOUT_MS)) {
      measure(now);
    }

    const delta = lastTickAt ? now - lastTickAt : 16;
    lastTickAt = now;
    // A couple of fast readings of the hovered line, then the darting rests
    // while the Eye keeps pulsing: calmer easing once settled.
    const phase =
      !dormant && focused && dart
        ? dartPhase(now - burstStartAt)
        : { settled: true, fraction: 0 };
    const phaseName =
      !dormant && focused ? (phase.settled ? "settled" : "burst") : "false";
    if (phaseName !== focusPhase) {
      focusPhase = phaseName;
      root.dataset.focus = phaseName;
    }
    const brisk = scrolling || (focused && !phase.settled);

    if (box && boxTarget) {
      const life = brisk ? BRISK_HALF_LIFE_MS : BOX_HALF_LIFE_MS;
      const nextX = approach(box.x, boxTarget.x, delta, life);
      const nextY = approach(box.y, boxTarget.y, delta, life);
      if (Math.abs(nextX - box.x) > 0.2 || Math.abs(nextY - box.y) > 0.2) {
        box.x = nextX;
        box.y = nextY;
        root.style.left = `${box.x.toFixed(1)}px`;
        root.style.top = `${box.y.toFixed(1)}px`;
      }
    }

    // The ray: excited by a pointer on a text line it darts along that line
    // in a fast round trip; during a turn the spotlight sweeps the thought.
    let dartAt = null;
    if (dormant) {
      rayRect = null;
      spotAim = null;
      rayAlpha = 0;
    } else if (focused && dart) {
      dartAt = phase.settled ? null : phase.fraction;
      rayRect = dart;
      spotAim = spotlightPoint(dart, phase.fraction);
      rayAlpha = dartFade(now - burstStartAt);
    } else if (spot) {
      rayRect = spot.rect;
      spotAim = spotlightPoint(spot.rect, spotlightSweep(now - spotStartAt));
      rayAlpha = 1;
    } else {
      rayRect = null;
      spotAim = null;
      rayAlpha = 0;
    }
    let goal = target;
    if (spotAim && eyeBox && (focused || state !== "searching")) {
      // The pupil focuses on the lit spot and darts with it, toward the line.
      const base = gazeOffset(
        { x: eyeBox.x, y: (eyeBox.top + eyeBox.bottom) / 2 },
        spotAim,
        MAX_GAZE_X,
        MAX_GAZE_Y,
      );
      goal = dartAt === null ? base : dartLook(dartAt, base);
    }
    if (!goal) goal = driftOffset(now);
    const gazeLife =
      focused && !phase.settled
        ? DART_HALF_LIFE_MS
        : brisk
          ? BRISK_HALF_LIFE_MS
          : GAZE_HALF_LIFE_MS;
    pose = {
      x: approach(pose.x, goal.x, delta, gazeLife),
      y: approach(pose.y, goal.y, delta, gazeLife),
    };

    pupilRx = approach(
      pupilRx,
      pupilRadiusFor(state, focused),
      delta,
      brisk ? BRISK_HALF_LIFE_MS : PUPIL_HALF_LIFE_MS,
    );

    let blink = 0;
    if (!dormant && blinkAllowed(state)) {
      if (now >= nextBlinkAt) {
        blinkStart = now;
        nextBlinkAt =
          now + BLINK_MIN_GAP_MS + Math.random() * (BLINK_MAX_GAP_MS - BLINK_MIN_GAP_MS);
      }
      blink = blinkStart ? blinkAmount(now - blinkStart) : 0;
    } else {
      blinkStart = 0;
      nextBlinkAt = Math.max(nextBlinkAt, now + BLINK_MIN_GAP_MS);
    }
    paint(now, blink, phase.settled);
    paintRays(now);
  }

  const observer = new win.MutationObserver(markDirty);
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  doc.addEventListener("scroll", onScroll, true);
  doc.addEventListener("pointermove", onPointerMove, { passive: true });
  doc.addEventListener("pointerdown", onPointerDown, { passive: true });
  doc.addEventListener("pointerleave", onPointerLeave, { passive: true });
  doc.addEventListener("pointercancel", onPointerCancel, { passive: true });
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
  subscribe((listener) => coddy.theme.onChange(listener), markDirty);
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
    doc.removeEventListener("scroll", onScroll, true);
  doc.removeEventListener("pointermove", onPointerMove);
  doc.removeEventListener("pointerdown", onPointerDown);
  doc.removeEventListener("pointerleave", onPointerLeave);
  doc.removeEventListener("pointercancel", onPointerCancel);
    win.removeEventListener("resize", markDirty);
    for (const handle of stops) handle.remove();
    root.remove();
  };
}

/** Renders the cursor sprite to a PNG data URL, or "" when the document has
 *  no 2D canvas (a test DOM). */
function cursorImage(doc, excited) {
  const canvas = doc.createElement("canvas");
  canvas.width = CURSOR_COLS;
  canvas.height = CURSOR_ROWS;
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return "";
  for (const cell of cursorPixels(excited)) {
    ctx.fillStyle = cell.color;
    ctx.fillRect(cell.x, cell.y, 1, 1);
  }
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}

/** Themed cursor: the calm Eye arrow wherever the platform draws its default
 *  pointer, and an excited, brighter one over controls. Text fields keep
 *  their own I-beam. Returns the injected style element, or null. */
function installCursor(doc) {
  const calm = cursorImage(doc, false);
  const hot = cursorImage(doc, true) || calm;
  if (!calm) return null;
  const style = doc.createElement("style");
  style.setAttribute("data-se-cursor", "");
  const { x, y } = CURSOR_HOTSPOT;
  style.textContent = [
    `html, body { cursor: url("${calm}") ${x} ${y}, auto; }`,
    `a, button, summary, label, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"] { cursor: url("${hot}") ${x} ${y}, pointer !important; }`,
  ].join("\n");
  (doc.head ?? doc.documentElement).append(style);
  return style;
}

export function activate(coddy) {
  if (typeof document === "undefined" || !document.body) return () => {};
  const cursor = installCursor(document);
  const overlay = coddy.ui.openOverlay({
    id: "eye",
    mount: (element) => mountEye(element, coddy),
  });
  return () => {
    overlay.remove();
    cursor?.remove();
  };
}
