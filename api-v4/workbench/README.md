# Project workbench

API 4 example, part of the Studio product (`extensions/workbench.zip`). It rebuilds the session list and working-copy overview entirely through `coddy.ui.registerSlot`, without touching host markup, HTML or stylesheets. The diagram below shows which host slots the extension fills.

![Workbench slot map](preview.svg)

## What it adds

- **Projects** (`workspace.left`, 256 px): sessions from `coddy.sessions.list({ limit: 100, archive: "exclude" })` grouped by pinned state and working folder, plus **New session**, **Search history**, **Choose project** (`coddy.workspace.pickFolder` + `coddy.workspace.open`), **Refresh** and **Settings**. A load failure shows *History unavailable* instead of breaking the panel.
- **Welcome** (`home.welcome`): a heading for the empty state.
- **Workspace** (`workspace.right`): folder and branch of the current session, buttons to Files, Terminal, Background tasks and the Changes panel.
- **Changes** (`workspace.right`): every file of `ctx.changes` with `+additions / -deletions`; selecting one opens the Preview panel; deleted files are disabled.
- **Preview** (`workspace.right`, 490 px): a read-only `file` element shown only while the session that owns the change is still active.
- **Activity** (`composer.before`): a Running tasks button that exists only while `ctx.runningTasks` is non-zero.
- **Working copy** (`chat.after`): a Review working copy button shown when the session changed files.

All labels have English and Russian strings, switched live through `coddy.i18n.onChange`.

## Install

Build the packages from the repository root (needs Python 3 and the Go toolchain from `api-v4/go.mod`):

```sh
python api-v4/build.py
```

Install `build/extensions-v4/extensions/workbench.zip` in **Settings > Extensions**, or install the `studio-v4` product, which enables it together with workspace-tabs, foxxycode-api and review-desk. Check the permissions before enabling.

## How it works

`activate(coddy)` registers seven slots and keeps a small state (`recent`, `failed`, `generation`). `refresh()` re-lists sessions and guards stale async completions with a generation counter and `coddy.signal`. Slot views are pure functions of the host-provided `ctx` (`sessionId`, `workspace`, `branch`, `runningTasks`, `changes`), so every redraw reflects the current session. Buttons carry either a host action name (`"newChat"`, `"history"`, `"files"`, `"settings"`...) or a callback; the Changes-to-Preview flow switches panels by updating the preview slot's view from the button's `prepare` hook.

## Manifest

- `required_features`: `ui.slots.v1`, `workspace.api`, `sessions.normalized`
- `permissions`: `ui.page`, `ui.alter`, `workspace.read`, `sessions.read`
- Files packaged: `manifest.json`, `main.js`
