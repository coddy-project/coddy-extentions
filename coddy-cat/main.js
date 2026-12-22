/* Coddy Cat: a small pixel cat that paces back and forth above the live
   status line while a Coddy turn is doing work (reasoning, writing an
   answer, running a tool or waiting for the model).
   The cat is an open overlay (`coddy.ui.openOverlay`), so it takes no clicks
   and never dims or blocks the app. Everything is drawn into one canvas;
   neither the transcript nor the composer is modified. Prefix `pc-` keeps
   clear of host classes. Pure helpers are exported for tests and the local
   prototype. */

export const CAT_COLS = 24;
export const CAT_ROWS = 12;
export const CAT_FRAME_COUNT = 4;
export const CAT_FRAME_MS = 120;
export const CAT_SPEED_PX_PER_S = 38;
export const CAT_TURN_PAUSE_MS = 280;
export const CAT_TRACK_INSET_PX = 0;
export const CAT_LIFT_PX = 1;
export const CAT_CELL_PX = 1;
export const CAT_LOOK_FRAME_COUNT = 2;
export const CAT_REST_ACTIONS = Object.freeze([
  "sit",
  "groom",
  "wash",
  "stretch",
  "look",
  "doze",
]);
export const CAT_POSE_FRAME_COUNTS = Object.freeze({
  walk: 4,
  sit: 1,
  groom: 4,
  wash: 4,
  stretch: 2,
  look: 2,
  doze: 2,
});
export const CAT_FIRST_REST_MIN_MS = 1300;
export const CAT_FIRST_REST_SPAN_MS = 1500;
export const CAT_WALK_MIN_MS = 1700;
export const CAT_WALK_SPAN_MS = 2300;
export const CAT_NOTICE_MIN_MS = 380;
export const CAT_NOTICE_SPAN_MS = 180;
export const CAT_NOTICE_COOLDOWN_MS = 900;

/** One palette for every frame: ink outline, ginger fur, stripes, cream
 *  muzzle and socks, pink ears and nose, teal collar, gold bell, dark eye,
 *  lavender sleep marks. */
export const CAT_PALETTE = Object.freeze({
  k: "#2a1c30",
  f: "#f3a24d",
  d: "#d47a35",
  l: "#ffe2b0",
  p: "#ff8f9f",
  e: "#251a2c",
  h: "#fff8ea",
  c: "#3fc8bd",
  b: "#ffd45c",
  w: "#fff4dc",
  z: "#b9a8d0",
});

/* ---------- the pixel sprite ---------- */

// Head and torso, drawn on a 24x12 grid. At one CSS pixel per cell the whole
// cat is 24x12 px: it fits in the gap between two transcript lines without
// touching their glyphs. Nothing here depends on the frame.
const CAT_BODY = Object.freeze([
  [0, 14, "k"],
  [0, 19, "k"],
  [1, 13, "kpk"],
  [1, 18, "kpk"],
  [2, 11, "kfpfkkkkpfk"],
  [3, 10, "kfffffffffffk"],
  [4, 10, "kffffffheffffk"],
  [5, 10, "kffffffeeffffk"],
  [6, 10, "kfffffflllpplk"],
  [7, 12, "kfffflklllk"],
  [6, 5, "kkkkk"],
  [7, 4, "kfddfdfl"],
  [8, 4, "kfdfflcbc"],
  [9, 8, "kkkkk"],
]);

// Two tail curls: the tip rises by one pixel in the alternating step.
const CAT_TAIL_A = Object.freeze([
  [2, 3, "kk"],
  [3, 2, "kfk"],
  [4, 1, "kfdk"],
  [5, 0, "kfdk"],
  [6, 0, "kffk"],
  [7, 1, "kfk"],
  [8, 2, "kf"],
  [9, 3, "k"],
]);

const CAT_TAIL_B = Object.freeze([
  [3, 3, "kk"],
  [4, 2, "kfk"],
  [5, 1, "kfdk"],
  [6, 0, "kfdk"],
  [7, 0, "kffk"],
  [8, 1, "kfk"],
  [9, 2, "kf"],
]);

const CAT_HIND_LEG = Object.freeze([
  [9, "kffk"],
  [10, "kwwk"],
  [11, "kkkk"],
]);

const CAT_FRONT_LEG = Object.freeze([
  [9, "kffk"],
  [10, "kwwwk"],
  [11, "kkkkk"],
]);

// Neutral, legs passing inward, neutral with the tail swung, stride open.
// The hind leg moves 4 -> 5 -> 4 -> 3 px while the front moves the other
// way; frame 0 doubles as the standing pose at a turn.
const CAT_WALK = Object.freeze([
  Object.freeze({ hind: 4, front: 13, tail: 0 }),
  Object.freeze({ hind: 5, front: 12, tail: 1 }),
  Object.freeze({ hind: 4, front: 13, tail: 1 }),
  Object.freeze({ hind: 3, front: 14, tail: 0 }),
]);

// Rest, grooming and alert poses: full 24x12 grids per animation frame,
// generated once from the same palette and inlined below.
const CAT_POSES = Object.freeze({
  sit: Object.freeze([
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffflklllk.",
      "kfkfdffllllcbkffk.......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwkkwwk.......",
      "kkkkkkkkkkkk.kkkk.......",
    ]),
  ]),
  groom: Object.freeze([
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffflkpllk.",
      "kfkfdffllllcbkffk.......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwkkwwk.......",
      "kkkkkkkkkkkk.kkkk.......",
    ]),
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkffkwwkpllk.",
      "kfkfdffllllcbckffk......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwk...........",
      "kkkkkkkkkkkk............",
    ]),
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffkwwpplk.",
      "kfkfdffllllcbckff...p...",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwk...........",
      "kkkkkkkkkkkk............",
    ]),
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffflklllk.",
      "kfkfdffllllcbkffk.......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwk.kwwk......",
      "kkkkkkkkkkkk.kkkk.......",
    ]),
  ]),
  wash: Object.freeze([
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffflwwllk.",
      "kfkfdffllllcbckffk......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwk...........",
      "kkkkkkkkkkkk............",
    ]),
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffffffffk",
      "..........kffffffkkffffk",
      "....kkkkkkkffffffwwlpplk",
      "kk.kfddfdfllkfffwwklllk.",
      "kfkfdffllllcbckff.......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwk...........",
      "kkkkkkkkkkkk............",
    ]),
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kfffffwwfffffk",
      "..........kffffffkkffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkffwwlklllk.",
      "kfkfdffllllcbc..........",
      "kfdkfdffllll.kff........",
      "kffdfkfllwwwk...........",
      "kkkkkkkkkkkk............",
    ]),
    Object.freeze([
      "..............k....k....",
      ".............kpk..kpk...",
      "..........kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffheffffk",
      "..........kffffffeeffffk",
      "....kkkkkkkfffffflwwpplk",
      "kk.kfddfdfllkfffflklllk.",
      "kfkfdffllllcbckffk......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwk...........",
      "kkkkkkkkkkkk............",
    ]),
  ]),
  stretch: Object.freeze([
    Object.freeze([
      "..kk....................",
      ".kfk....................",
      "kfdk..........k....k....",
      "kfdk.........kpk..kpk...",
      ".kfkkkkkk.kfpfkkkkpfk...",
      "..kfddfdflkfffffffffffk.",
      "..kffffdffkffffffheffffk",
      "..kffffdffkffffffeeffffk",
      "..kfffffffkfffffflllpplk",
      "....kffk.kffkffkffffklk.",
      "....kwwk.kwwk.kfkwwwwk..",
      "....kkkk.kkkk...kkkkkk..",
    ]),
    Object.freeze([
      "..kk....................",
      ".kfk..........k....k....",
      "kfdk.........kpk..kpk...",
      "kfdkkkkkk.kfpfkkkkpfk...",
      ".kkfddfdflkfffffffffffk.",
      "..kffffdffkffffffheffffk",
      "..kffffdffkffffffeeffffk",
      "..........kfffffflllpplk",
      "..kfffffffffkfffflklllk.",
      "....kffk.kffk.kkffffk...",
      "....kwwk.kwwk...kwwwwk..",
      "....kkkk.kkkk...kkkkkk..",
    ]),
  ]),
  doze: Object.freeze([
    Object.freeze([
      "..............k....k....",
      ".....zzz.....kpk..kpk...",
      "......z...kfpfkkkkpfk...",
      ".....zzz..kfffffffffffk.",
      "..........kffffffffffffk",
      "..........kffffffkkffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffflklllk.",
      "kfkfdffllllcbkffk.......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwkkwwk.......",
      "kkkkkkkkkkkk.kkkk.......",
    ]),
    Object.freeze([
      ".....zzz......k....k....",
      "......z......kpk..kpk...",
      ".....zzz..kfpfkkkkpfk...",
      "..........kfffffffffffk.",
      "..........kffffffffffffk",
      "..........kffffffkkffffk",
      "....kkkkkkkfffffflllpplk",
      "kk.kfddfdfllkfffflklllk.",
      "kfkfdffllllcbkffk.......",
      "kfdkfdffllll.kffk.......",
      "kffdfkfllwwwkkwwk.......",
      "kkkkkkkkkkkk.kkkk.......",
    ]),
  ]),
});

const catGridCache = new Map();

function normalizedFrame(frame, count = CAT_FRAME_COUNT) {
  const total = Number.isFinite(count) && count > 0 ? Math.trunc(count) : 1;
  const n = Number.isFinite(frame) ? Math.trunc(frame) : 0;
  return ((n % total) + total) % total;
}

function stampCell(grid, y, x, text) {
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char !== ".") grid[y][x + i] = char;
  }
}

function blinkEyelid(grid) {
  // Only poses with the standard open eye can blink. Sleep and face-wash
  // frames already have their own closed eye; the stretch pose skips it.
  if (grid[4][17] !== "h" || grid[4][18] !== "e") return;
  grid[4][17] = "f";
  grid[4][18] = "f";
  grid[5][17] = "k";
  grid[5][18] = "k";
}

function buildWalkGrid(index) {
  const grid = Array.from({ length: CAT_ROWS }, () =>
    new Array(CAT_COLS).fill("."),
  );
  const walk = CAT_WALK[index];
  for (const [y, x, text] of walk.tail ? CAT_TAIL_B : CAT_TAIL_A) {
    stampCell(grid, y, x, text);
  }
  for (const [y, x, text] of CAT_BODY) {
    stampCell(grid, y, x, text);
  }
  for (const [y, text] of CAT_HIND_LEG) {
    stampCell(grid, y, walk.hind, text);
  }
  for (const [y, text] of CAT_FRONT_LEG) {
    stampCell(grid, y, walk.front, text);
  }
  return grid;
}

/** Builds one 24x12 sprite frame as 12 immutable strings.
 *  `pose` is walk, sit, groom, wash, stretch, look or doze. `look` is the
 *  alert standing pose (walk frames 0 and 2 without moving). `blink` closes
 *  an open eye in place; the cache holds every rendered pose/frame. */
export function composeCat(pose = "walk", frame = 0, blink = false) {
  if (pose === "look") {
    const index = normalizedFrame(frame, CAT_LOOK_FRAME_COUNT);
    return composeCat("walk", index === 0 ? 0 : 2, blink);
  }
  const name =
    pose === "walk" || (CAT_POSES && Object.hasOwn(CAT_POSES, pose))
      ? pose
      : "walk";
  const count = CAT_POSE_FRAME_COUNTS[name] ?? 1;
  const index = normalizedFrame(frame, count);
  const key = `${name}:${index}:${blink === true ? 1 : 0}`;
  const cached = catGridCache.get(key);
  if (cached) return cached;

  const grid =
    name === "walk"
      ? buildWalkGrid(index)
      : CAT_POSES[name][index].map((row) => row.split(""));
  if (blink === true) blinkEyelid(grid);

  const rows = Object.freeze(grid.map((row) => row.join("")));
  catGridCache.set(key, rows);
  return rows;
}

/** Paints one pose frame into `canvas` and returns its backing size. `pixel`
 *  is the size of one sprite pixel in canvas pixels. A negative `direction`
 *  mirrors the cat around its own center. */
export function drawCat(
  canvas,
  pixel,
  pose = "walk",
  frame = 0,
  direction = 1,
  blink = false,
) {
  const cell = Math.max(1, Math.round(pixel));
  const width = CAT_COLS * cell;
  const height = CAT_ROWS * cell;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { width, height };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(direction < 0 ? -1 : 1, 0, 0, 1, direction < 0 ? width : 0, 0);

  const rows = composeCat(pose, frame, blink);
  let lastInk = "";
  for (let y = 0; y < CAT_ROWS; y++) {
    const row = rows[y];
    for (let x = 0; x < CAT_COLS; x++) {
      const ink = row[x];
      if (ink === ".") continue;
      if (ink !== lastInk) {
        ctx.fillStyle = CAT_PALETTE[ink];
        lastInk = ink;
      }
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { width, height };
}

/* ---------- chat state and placement ---------- */

// Work phases of a running turn. The cat is hidden while the agent is idle
// or blocked on the operator (permission / question).
const WALK_ACTIVITIES = new Set([
  "thinking",
  "writing",
  "tool",
  "waiting",
  "preparing",
]);

/** The cat paces for every working activity of a live turn. A pending
 *  permission or question parks it, and an idle turn hides it. */
export function shouldWalk(status) {
  if (!status || status.turnActive !== true) return false;
  if (status.permissionPending === true || status.questionPending === true) {
    return false;
  }
  return typeof status.activity === "string" && WALK_ACTIVITIES.has(status.activity);
}

/** The cat belongs to the chat screen. Settings, Extensions, History,
 *  Scheduler, Docs and other rail screens are not chat routes, so a menu
 *  open over a still-running turn hides it instead of drawing on top.
 *  Hosts before the navigation API (or a route snapshot without a branch)
 *  keep the old chat-only behaviour. */
export function isChatRoute(route) {
  if (route === null || route === undefined) return true;
  if (typeof route !== "object" || typeof route.branch !== "string") return true;
  return route.branch === "session";
}

/** The visible live status line of the running turn, or null. Finished
 *  summaries, idle slots and tasks-only rows are not live phrases. */
export function findStatusLine(doc) {
  if (!doc?.querySelectorAll) return null;
  const containers = doc.querySelectorAll('[data-testid="typing-dots"]');
  const nodes = containers.length ? containers : doc.querySelectorAll(".typing-dots");
  let found = null;
  for (const container of nodes) {
    if (container.closest?.(".typing-dots-slot")) continue;
    const status = container.querySelector(".typing-dots-status");
    if (!status) continue;
    if (status.classList.contains("typing-dots-status--finished")) continue;
    if (status.classList.contains("typing-dots-status--tasks-only")) continue;
    const verb = status.querySelector(".typing-dots-status-verb");
    if (!verb || !verb.textContent?.trim()) continue;
    const rect = status.getBoundingClientRect?.();
    if (!rect || rect.width < 1 || rect.height < 1) continue;
    found = { status, verb, rect, text: verb.textContent.trim() };
  }
  return found;
}

/** Computes where the cat may stand: `top` is the cat's top edge, `minX` and
 *  `maxX` bound its left edge so the sprite stays inside the width of the live
 *  status text, not over the empty half of the column, and inside the vertical
 *  viewport. Null when there is no room. */
export function placeCat(input) {
  const {
    statusRect,
    trackRect,
    viewportRect,
    viewportWidth,
    viewportHeight,
    catWidth,
    catHeight,
    inset = CAT_TRACK_INSET_PX,
    lift = CAT_LIFT_PX,
  } = input ?? {};
  if (!statusRect || !trackRect) return null;
  if (![viewportWidth, viewportHeight, catWidth, catHeight].every(Number.isFinite)) {
    return null;
  }
  if (catWidth < 1 || catHeight < 1) return null;

  const viewTop = Math.max(0, viewportRect?.top ?? 0);
  const viewBottom = Math.min(viewportHeight, viewportRect?.bottom ?? viewportHeight);
  if (viewBottom <= viewTop) return null;
  if (statusRect.bottom <= viewTop || statusRect.top >= viewBottom) return null;

  // The cat's feet rest just above the live status line, which means its
  // whole body has to fit in the visible transcript area above it.
  const top = Math.round(statusRect.top - catHeight - lift);
  if (top < viewTop) return null;

  // The track is the text line itself: the cat's tail and nose never leave
  // the width occupied by the status phrase (with its clock and token count).
  const leftBound = Math.max(trackRect.left + inset, 6);
  const rightBound = Math.min(trackRect.right - inset, viewportWidth - 6);
  if (rightBound - leftBound < catWidth) return null;

  return { top, minX: leftBound, maxX: rightBound - catWidth };
}

/* ---------- back-and-forth walker ---------- */

const STRIDE_PER_FRAME_PX = CAT_SPEED_PX_PER_S * (CAT_FRAME_MS / 1000);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Starts at the left edge of the track, walking right. */
export function createWalker(bounds) {
  const minX = Number.isFinite(bounds?.minX) ? bounds.minX : 0;
  const maxX = Math.max(minX, Number.isFinite(bounds?.maxX) ? bounds.maxX : minX);
  return {
    x: minX,
    direction: 1,
    stride: 0,
    turnAt: 0,
    pausedUntil: 0,
    frame: 0,
    walking: false,
  };
}

/** Advances the walker by `deltaMs`. At an edge the cat stops for
 *  CAT_TURN_PAUSE_MS facing that edge, turns in place, then walks back.
 *  Returns a fresh state; the input object is never modified. */
export function advanceWalker(state, deltaMs, bounds, nowMs) {
  const minX = Number.isFinite(bounds?.minX) ? bounds.minX : 0;
  const maxX = Math.max(minX, Number.isFinite(bounds?.maxX) ? bounds.maxX : minX);
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  let x = clamp(Number.isFinite(state?.x) ? state.x : minX, minX, maxX);
  let direction = state?.direction === -1 ? -1 : 1;
  let stride = Number.isFinite(state?.stride) ? Math.max(0, state.stride) : 0;
  let turnAt = state?.turnAt === 1 || state?.turnAt === -1 ? state.turnAt : 0;
  let pausedUntil = Number.isFinite(state?.pausedUntil) ? state.pausedUntil : 0;
  const dt = Number.isFinite(deltaMs) ? Math.max(0, Math.min(100, deltaMs)) : 0;

  if (maxX - minX < 0.5) {
    return {
      x: minX,
      direction,
      stride: 0,
      turnAt: 0,
      pausedUntil: 0,
      frame: 0,
      walking: false,
    };
  }

  if (turnAt !== 0) {
    if (now < pausedUntil) {
      return {
        x,
        direction,
        stride: 0,
        turnAt,
        pausedUntil,
        frame: 0,
        walking: false,
      };
    }
    // The pause is over: face the new direction and start the first step.
    direction = turnAt;
    turnAt = 0;
    pausedUntil = 0;
    stride = 0;
  }

  const distance = CAT_SPEED_PX_PER_S * (dt / 1000);
  let nextX = x + direction * distance;
  let nextStride = stride + distance;

  if (nextX >= maxX) {
    nextX = maxX;
    turnAt = -1;
    pausedUntil = now + CAT_TURN_PAUSE_MS;
    nextStride = 0;
  } else if (nextX <= minX) {
    nextX = minX;
    turnAt = 1;
    pausedUntil = now + CAT_TURN_PAUSE_MS;
    nextStride = 0;
  }

  const frame = turnAt !== 0 ? 0 : Math.floor(nextStride / STRIDE_PER_FRAME_PX) % CAT_FRAME_COUNT;
  return {
    x: nextX,
    direction,
    stride: nextStride,
    turnAt,
    pausedUntil,
    frame,
    walking: turnAt === 0,
  };
}

/* ---------- behavior: pacing, sitting, grooming, sleep and events ---------- */

// Weighted menu of things the cat can stop to do. The key is the current
// work activity; every list sums to 100. `look` is also triggered directly
// by an activity change, and `doze` becomes likely while waiting for a model.
const REST_PLANS = Object.freeze({
  thinking: Object.freeze([
    ["sit", 24], ["groom", 28], ["wash", 18],
    ["stretch", 12], ["look", 10], ["doze", 8],
  ]),
  writing: Object.freeze([
    ["sit", 20], ["groom", 18], ["wash", 10],
    ["stretch", 14], ["look", 30], ["doze", 8],
  ]),
  tool: Object.freeze([
    ["sit", 20], ["groom", 16], ["wash", 10],
    ["stretch", 10], ["look", 36], ["doze", 8],
  ]),
  waiting: Object.freeze([
    ["sit", 24], ["groom", 22], ["wash", 12],
    ["stretch", 8], ["look", 10], ["doze", 24],
  ]),
  preparing: Object.freeze([
    ["sit", 18], ["groom", 14], ["wash", 8],
    ["stretch", 16], ["look", 38], ["doze", 6],
  ]),
});

const REST_DURATIONS = Object.freeze({
  sit: [900, 1500],
  groom: [1450, 2200],
  wash: [1150, 1750],
  stretch: [700, 1000],
  look: [420, 650],
  doze: [1800, 2800],
});

function roll01(value) {
  return Number.isFinite(value) ? Math.min(0.999999, Math.max(0, value)) : 0;
}

function rollRandom(random) {
  return roll01((typeof random === "function" ? random : Math.random)());
}

/** Picks a rest action from the plan for `activity`. `avoid` is skipped
 *  when another action is available, so two rests in a row differ. */
export function chooseRestAction(activity, roll = 0, avoid = null) {
  const plan = REST_PLANS[activity] ?? REST_PLANS.thinking;
  const filtered = avoid ? plan.filter(([action]) => action !== avoid) : plan;
  const options = filtered.length ? filtered : plan;
  let total = 0;
  for (const [, weight] of options) total += weight;
  let target = roll01(roll) * total;
  for (const [action, weight] of options) {
    if (target < weight) return action;
    target -= weight;
  }
  return options[options.length - 1][0];
}

/** Milliseconds a rest action lasts, linearly interpolated by `roll`. */
export function restDurationMs(action, roll = 0) {
  const [min, max] = REST_DURATIONS[action] ?? REST_DURATIONS.sit;
  return Math.round(min + roll01(roll) * (max - min));
}

/** Which animation frame of a stationary pose is shown after `elapsedMs`. */
export function poseFrameIndex(action, elapsedMs) {
  const t = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  switch (action) {
    case "groom":
      return Math.floor(t / 155) % CAT_POSE_FRAME_COUNTS.groom;
    case "wash":
      return Math.floor(t / 150) % CAT_POSE_FRAME_COUNTS.wash;
    case "stretch":
      return Math.floor(t / 300) % CAT_POSE_FRAME_COUNTS.stretch;
    case "look":
      return Math.floor(t / 180) % CAT_LOOK_FRAME_COUNT;
    case "doze":
      return Math.floor(t / 850) % CAT_POSE_FRAME_COUNTS.doze;
    default:
      return 0;
  }
}

/** New routine: starts walking immediately, first rest in 1.3-2.8 s. */
export function createRoutine(nowMs = 0, random = Math.random) {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const first = Math.round(
    CAT_FIRST_REST_MIN_MS + rollRandom(random) * CAT_FIRST_REST_SPAN_MS,
  );
  return {
    action: "walk",
    startedAt: now,
    until: 0,
    nextRestAt: now + first,
    lastActivity: null,
    lastRestAction: null,
    nextNoticeAt: now + 700,
  };
}

/** Advances the behavior routine. Pure: returns a new state.
 *
 *  Event order while walking:
 *  1. A change of work activity pauses the walk for a short alert `look`
 *     (with a 900 ms cooldown, and only when the walker is not turning).
 *  2. When `nextRestAt` is due, a weighted rest action starts (sit, groom,
 *     wash, stretch, look or doze); the previous rest action is avoided.
 *  A rest ends by returning to `walk`; its `nextRestAt` was set when it began,
 *  so the cat walks for 1.7-4.0 s before stopping again.
 *  `options.canRest` and `options.canNotice` let the walker block reactions
 *  during an edge-turn pause. */
export function advanceRoutine(
  routine,
  nowMs,
  activity,
  options = {},
  random = Math.random,
) {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const base =
    routine && typeof routine === "object" ? routine : createRoutine(now, random);
  const next = { ...base, lastActivity: activity };

  if (base.action !== "walk") {
    if (now >= (Number.isFinite(base.until) ? base.until : 0)) {
      return { ...next, action: "walk", startedAt: now };
    }
    return next;
  }

  if (
    options.canNotice !== false &&
    base.lastActivity !== null &&
    base.lastActivity !== undefined &&
    base.lastActivity !== activity &&
    now >= (Number.isFinite(base.nextNoticeAt) ? base.nextNoticeAt : 0)
  ) {
    const duration = Math.round(
      CAT_NOTICE_MIN_MS + rollRandom(random) * CAT_NOTICE_SPAN_MS,
    );
    const until = now + duration;
    return {
      ...next,
      action: "look",
      startedAt: now,
      until,
      nextNoticeAt: until + CAT_NOTICE_COOLDOWN_MS,
      nextRestAt: Math.max(
        Number.isFinite(base.nextRestAt) ? base.nextRestAt : until,
        until + 600,
      ),
    };
  }

  if (
    options.canRest !== false &&
    now >= (Number.isFinite(base.nextRestAt) ? base.nextRestAt : 0)
  ) {
    const action = chooseRestAction(
      activity,
      rollRandom(random),
      base.lastRestAction,
    );
    const duration = restDurationMs(action, rollRandom(random));
    const until = now + duration;
    const walkDelay = Math.round(
      CAT_WALK_MIN_MS + rollRandom(random) * CAT_WALK_SPAN_MS,
    );
    return {
      ...next,
      action,
      startedAt: now,
      until,
      nextRestAt: until + walkDelay,
      lastRestAction: action,
    };
  }

  return next;
}

/* ---------- the overlay ---------- */

function readStatus(coddy) {
  try {
    return coddy?.chat?.status?.() ?? null;
  } catch {
    return null;
  }
}

function readRoute(coddy) {
  try {
    return coddy?.nav?.currentRoute?.() ?? null;
  } catch {
    return null;
  }
}

function measurePlacement(doc, win, catWidth, catHeight) {
  const line = findStatusLine(doc);
  if (!line) return null;
  const scroll = doc.querySelector("#messages.chat-scroll, .chat-scroll");
  const scrollRect = scroll?.getBoundingClientRect();
  const viewportRect = {
    top: Math.max(0, scrollRect?.top ?? 0),
    bottom: Math.min(win.innerHeight, scrollRect?.bottom ?? win.innerHeight),
  };
  return placeCat({
    statusRect: line.rect,
    trackRect: line.rect,
    viewportRect,
    viewportWidth: win.innerWidth,
    viewportHeight: win.innerHeight,
    catWidth,
    catHeight,
  });
}

/** Mounts the decorative cat box inside the overlay element Coddy provides.
 *  Returns a cleanup function that stops the animation and removes the box. */
export function mountCoddyCat(element, coddy) {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  if (!win) return () => {};

  const root = doc.createElement("div");
  root.className = "pc-cat";
  root.hidden = true;
  root.setAttribute("aria-hidden", "true");
  const canvas = doc.createElement("canvas");
  canvas.className = "pc-cat-canvas";
  root.append(canvas);
  const catWidth = CAT_COLS * CAT_CELL_PX;
  const catHeight = CAT_ROWS * CAT_CELL_PX;
  root.style.width = `${catWidth}px`;
  root.style.height = `${catHeight}px`;
  element.append(root);

  let stopped = false;
  let raf = 0;
  let shown = false;
  let lastNow = 0;
  let walkState = null;
  let routine = null;
  let blinkUntil = 0;
  let nextBlinkAt = 0;

  const hide = () => {
    if (shown) {
      root.hidden = true;
      delete root.dataset.action;
    }
    shown = false;
    lastNow = 0;
    walkState = null;
    routine = null;
  };

  const tick = (now) => {
    if (stopped) return;
    raf = win.requestAnimationFrame(tick);

    const status = readStatus(coddy);
    if (!shouldWalk(status) || !isChatRoute(readRoute(coddy))) {
      hide();
      return;
    }

    const placement = measurePlacement(doc, win, catWidth, catHeight);
    if (!placement) {
      hide();
      return;
    }

    if (!shown) {
      shown = true;
      root.hidden = false;
      lastNow = now;
      walkState = createWalker(placement);
      routine = createRoutine(now);
      nextBlinkAt = now + 1900 + Math.random() * 2600;
      blinkUntil = 0;
    }

    const dt = lastNow > 0 ? clamp(now - lastNow, 0, 100) : 0;
    lastNow = now;

    // Behavior runs even when Windows reports reduced motion: pacing,
    // sitting and grooming are the feature itself.
    const previousAction = routine.action;
    const atEdgePause = walkState.turnAt !== 0;
    routine = advanceRoutine(
      routine,
      now,
      status.activity,
      { canRest: !atEdgePause, canNotice: !atEdgePause },
      Math.random,
    );

    let pose = routine.action;
    let poseFrame;
    if (routine.action === "walk") {
      walkState = advanceWalker(walkState, dt, placement, now);
      poseFrame = walkState.frame;
    } else {
      if (previousAction === "walk") {
        // Stop on the spot with a neutral stride for the first rest frame.
        walkState = { ...walkState, stride: 0, frame: 0 };
      }
      // The status phrase width can change while the cat rests; stay inside.
      const x = clamp(walkState.x, placement.minX, placement.maxX);
      if (x !== walkState.x) walkState = { ...walkState, x };
      poseFrame = poseFrameIndex(routine.action, now - routine.startedAt);
    }

    if (now >= nextBlinkAt) {
      blinkUntil = now + 130;
      nextBlinkAt = now + 2600 + Math.random() * 3000;
    }
    const blink = now < blinkUntil;

    drawCat(
      canvas,
      CAT_CELL_PX,
      pose,
      poseFrame,
      walkState.direction,
      blink,
    );
    if (root.dataset.action !== routine.action) {
      root.dataset.action = routine.action;
    }
    root.style.left = `${walkState.x.toFixed(2)}px`;
    root.style.top = `${placement.top}px`;
  };

  // Publish one frame immediately so an already-running turn shows the cat
  // without waiting for the next display refresh.
  tick(win.performance?.now?.() ?? 0);

  return () => {
    stopped = true;
    win.cancelAnimationFrame(raf);
    root.remove();
  };
}

/** Coddy extension entry point. */
export function activate(coddy) {
  if (typeof document === "undefined" || !document.body) return () => {};
  const overlay = coddy.ui.openOverlay({
    id: "coddy-cat",
    mount: (element) => mountCoddyCat(element, coddy),
  });
  return () => overlay.remove();
}
