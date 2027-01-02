import { DUCK_SVG, CANNON_SVG } from "./duckArt.js";

import { TRICK_CATALOG } from "./tricks.js";
import { PROP_SPRITES } from "./propSprites.js";

export const TRICKS = TRICK_CATALOG.map(({ id }) => id);
export const TRICK_LABELS = Object.fromEntries(TRICK_CATALOG.map(({ id, caption }) => [id, caption]));

export function mountDuckStage(container, controlsEl, opts = {}) {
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
