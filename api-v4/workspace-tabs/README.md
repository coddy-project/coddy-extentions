# Code & Cowork (workspace-tabs)

API 4 example, part of the Studio product (`extensions/workspace-tabs.zip`). It registers two workspace tabs, each pinned to its own folder and its own tool set, and lets the operator re-point either tab through the Extensions menu.

![Code and Cowork tabs](preview.svg)

## What it adds

- A **Code** tab bound to the current workspace (`coddy.workspace.current()`), offering the agent `read`, `glob`, `grep`, `print_tree`, `question` plus the writing tools `edit`, `write`, `apply_patch` and `run_command`.
- A **Cowork** tab bound to the most recently used *other* folder (`coddy.workspace.listRecent()`, falling back to the current one), offering the same readers plus `websearch`, `coddy_docs_search` and `coddy_docs_read` instead of write access.
- Two Extensions menu items, *Code · Choose folder* and *Cowork · Choose folder*. Picking a folder persists it under `extension_values.workspace-tabs` (`coddy.settings.set`), re-registers the tab on the new workspace and activates it.

Each tab keeps its own sessions and drafts per folder, so sending a message in each and switching back shows separate histories and tool catalogs.

## Install

```sh
python api-v4/build.py
```

Install `build/extensions-v4/extensions/workspace-tabs.zip` in **Settings > Extensions**, or install the `studio-v4` product. The folder choices can also be preconfigured under `extension_values.workspace-tabs` (`code` and `cowork` keys), which the extension reads with `coddy.settings.get` before falling back to the defaults above.

## How it works

`activate(coddy)` is a single pass: for each tab spec it calls `coddy.tabs.register({ id, title, workspace, tools })`, stores the handle, and registers a menu item whose `onSelect` runs `pickFolder` → `settings.set` → `tab.remove()` → `register(folder)` → `tab.activate()`. Menu titles localize to Russian when `coddy.i18n.locale()` is `ru`.

## Manifest

- `required_features`: `workspace.tabs.v1`, `workspace.api`
- `permissions`: `ui.page`, `sessions.read`, `workspace.switch`, `config.read`, `config.write`
- Files packaged: `manifest.json`, `main.js`
