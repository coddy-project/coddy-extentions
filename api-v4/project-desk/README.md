# Project Desk

Optional API 4 example (`optional/project-desk.zip`). It combines a paged project and conversation browser with a Code/Chat workspace-tab switcher in a single extension, and takes over the navigation rail so the panels are the primary UI.

![Project Desk layout](preview.svg)

## What it adds

- **Projects** (`workspace.left`, 290 px, with search): the current page of 80 sessions grouped by folder, a **Pinned** group first, plus recent folders from `coddy.workspace.listRecent()` that have no chats. Folders sharing a basename show their full path instead. Paging buttons **Older conversations** / **Newer conversations** walk the list 80 rows at a time; search filters folder or title within the loaded page.
- **Code / Chat tabs** (`coddy.tabs.register`): every selected folder registers both tabs. **Code** inherits the host tool policy (no explicit `tools` list); **Chat** advertises `tools: []`, so the model gets none. Each mode keeps its own sessions and drafts per folder.
- **Details** (`workspace.right`, 272 px): project name and branch, shortcuts to Files, Terminal, Background tasks and Review changes, a collapsible **Session info** group (updated time, tags, session ID), and up to 100 changed files. Clicking a file swaps the panel to a read-only `file` preview; deleted files and unsafe paths (absolute, backslashes, `..` segments) are disabled.
- **Navigation takeover**: on activation it calls `coddy.ui.configureNavigation({ hideRail: true, hideDefaultTab: true })`. **Show Coddy navigation** at the bottom of Projects restores the rail and the default tab, and the same button hides it again.

## How it works

`bind(path)` is the single place that re-registers the two tabs on a folder; it refuses non-absolute workspaces. `navigate()` binds the folder, then opens a session or starts a new one in the current mode; on failure it restores the previous folder and shows *Cannot open this folder or chat*. A session row remembers its `workspaceTab`, so opening a chat from the list lands in its own mode. Sessions load via `coddy.sessions.list({ archive: "exclude", offset, limit: 81 })` - the extra row detects `hasMore`. Reloads happen on `turnEnded`, on window focus (`focusChanged`), and on `tabChanged` the panel binds to the session's folder after a refresh.

## Try it

```sh
python api-v4/build.py
```

Install `build/extensions-v4/optional/project-desk.zip` on its own. If you already run Workbench plus Code & Cowork, disable those first to avoid duplicate controls.

## Manifest

- `required_features`: `ui.slots.v1`, `ui.navigation.v1`, `workspace.tabs.v1`, `workspace.api`, `sessions.normalized`
- `permissions`: `ui.page`, `ui.alter`, `sessions.read`, `workspace.switch`, `workspace.read`
- Files packaged: `manifest.json`, `main.js`

## Testing

`main.node.mjs` stubs the host and verifies folder switching re-registers tabs, paging exposes exactly 80 rows per page, the navigation hide/show toggle works, pinned chats group correctly, file previews are scoped to their session, and the details panel collapses.
