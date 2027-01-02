# OK, coddy

Rubber-duck mini-chat for Coddy (API 1) based on the `coddy-duck-prototype` design, wired to real models instead of canned replies. The **🦆 ОК, кодди** composer button opens a floating mini-chat with three surfaces: `/btw` side questions, a `Subchat · ask` child session, and a rubber duck with 100 CSS tricks.

![Live OK, coddy mini-chat panel](screenshot.png)

![Labeled overview of /btw, ask subchat and duck surfaces](preview.svg)

## What changes compared to the original example

- **Real model replies.** Messages stream from Coddy's `/v1/responses` endpoint; no canned echo.
- **`/btw` side questions (Claude Code style).** Uses a direct model call (`model` = concrete model id, never a profile) without `X-Coddy-Session-ID`, so Coddy runs it against ephemeral state: nothing is written into the main session's history and no session bundle is created on disk. It runs while the main agent is busy and uses the latest ~14 parent session messages as snapshot context (the hint text says plainly that this snapshot goes to the selected model). Keeps the last 20 exchanges in memory until cleared.
- **`Subchat · ask` (Kimi subchat style).** Sends `model: "ask"` with `metadata.model` so the child session always runs in read-only `ask` mode regardless of the main composer's mode. On the first turn it pre-creates the child session in the parent session's workspace (`POST /coddy/sessions/{id}/workspace`) before any read tools run, includes `<parent-session-context>` in the first prompt, tags the session `ok-coddy-subchat`, names it `↳ Subchat: …` and saves the parent→child link only after a successful first answer. `↗` opens the child session full-screen; `🧹` archives it and starts a fresh one.
- **Rubber duck with 100 CSS tricks.** Same rubber-duck SVG body; 100 unique tricks driven by CSS `@keyframes` and up to two layered accessory sprites (10 transparent sprites generated with Codex CLI's built-in OpenAI `imagegen` skill). Compact scrollable grid with filter, `N / 100` counter, random trick and autoplay that pauses on hidden tabs, closed chat, manual pause and `prefers-reduced-motion`.
- **Tickets with diagnostics, docs review and screenshots.** The «Отправить тикет» checkbox never sends anything automatically. After the reply a dedicated prompt builds a Markdown ticket from collected read-only host/session diagnostics, workspace `README.md`/`AGENTS.md` excerpts plus topic-relevant linked `.md` docs, and attached screenshots. Screenshots can be pasted (`Ctrl+V`/`Cmd+V`), chosen from files, or captured via `getDisplayMedia` where available (a clipboard/file fallback card opens on OSes/desktops without `getDisplayMedia`, with OS-specific shortcut hints). Ticket cards show thumbnails, download links, «В основной ввод» (inserts text and calls `coddy.composer.attachFiles`) and an optional GitHub issue button.
- **`ok-coddy-addon` compatibility.** The registered drawer panel keeps `hooks: ["tricks", "footer"]` and its `tricks` command handler (`hooks.invoke("ok-coddy/tricks", { name: "disco" })` runs the dance trick). The first menu item opens the panel; the composer control and other menu items open the floating overlay.

## Build and package

Requires Node.js 20+ and Python 3. The bundler is a zero-dependency script committed in the folder; source modules live in `src/` and are bundled into a single self-contained `main.js` because the host loads it from a blob URL.

```sh
node ok-coddy/build.mjs
(cd ok-coddy && python3 -m zipfile -c ../ok-coddy.zip manifest.json main.js style.css)
python3 -m zipfile -l ok-coddy.zip
```

The ZIP must contain only `manifest.json`, `main.js` and `style.css` at the archive root (no `src/`, tests or guides).

## Install and try

Install through **Settings → Extensions → Install ZIP**, review the version, permissions and SHA-256, then **Enable → Accept risk and enable**. Or via CLI: `coddy extensions install ok-coddy.zip` and `coddy extensions enable ok-coddy <sha256>`.

Open it with **🦆 ОК, кодди** in the composer action row, **Alt+Shift+K**, the Extensions menu items (**ОК, кодди — панель** for the drawer panel, **ОК, кодди — мини-чат /btw** for the floating overlay) or the **ОК, кодди** page. Mini-chat commands: `/btw <question>`, `/subchat <question>`, `/clear`.

## Permissions, features and dependencies

Manifest permissions: `ui.page` (page, menu item, panel and composer control registration), `sessions.read` (`sessions.state`/`messages` for parent context), `sessions.prompt` (sending messages to child `ask` sessions), `sessions.title` (naming child subchat sessions via `coddy.sessions.rename`). Required feature: `composer.controls`. Engine range is intentionally left open in the manifest so older 1.5.x clients decide via feature detection (`coddy.composer?.` etc.).

No bundled npm dependencies; generated prop PNGs are embedded as data URLs in `src/propSprites.js`. GitHub issue creation uses browser `fetch` to `https://api.github.com` (CORS enabled) only after clicking «Создать GitHub issue».

## Limitations and privacy notes

- `/btw` makes a tool-less direct completion and sends a session snapshot to the chosen model; it does not touch the main transcript.
- Extension settings are stored as scalar values in `config.yaml` under `extension_values` and are readable in config; do not paste high-privilege tokens. GitHub tokens are sent only to `api.github.com`.
- GitHub REST does not embed local files into an issue body: screenshot download links on the card are provided for manual upload.
- Browser/web-UI extension only (API 1); `getDisplayMedia` is unavailable inside Coddy's native desktop WebView and uses the clipboard/file fallback there.

## Focused tests

From the repository root with `coddy-agent` checked out beside it at the CI-pinned SDK revision and dependencies installed (`npm ci --ignore-scripts` in both places):

```sh
CODDY_AGENT_UI=../coddy-agent/external/ui npm test -- ok-coddy/
CODDY_AGENT_UI=../coddy-agent/external/ui npm test -- ok-coddy-addon/
```

The suite uses local Vitest/jsdom fixtures and mocked `/v1/responses` SSE streams (including non-multimodal fallback and stream failures); it never calls a live model.
