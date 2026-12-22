# Review Desk

API 4 example, part of the Studio product (`extensions/review-desk.zip`). It adds a read-only **Review** workspace tab and a `#review` send marker that attaches a code-review checklist to the outgoing request as context.

![Review Desk flow](preview.svg)

## What it adds

- A **Review** tab (`coddy.tabs.register`) bound to the folder active at startup, offering only `read`, `glob`, `grep` and `print_tree`.
- A **composer.before** slot, rendered only while the Review tab is current, with three actions: **New review** (`tab.newSession()`), **Latest review** (reopens the most recent unarchived session of the tab via `tab.listSessions`/`tab.openSession`) and **Add #review** (prepends the marker to the composer draft once).
- A `coddy.composer.beforeSubmit` hook: when the send's workspace equals the tab's folder and the text starts with `#review`, it calls `attachContext` with the checklist *"Review for regressions and missing tests. Cite file paths and lines. Do not edit files."* If foxxycode-api is enabled, it also appends `Review request SHA-256: <digest>` computed by the namespace's WASM method.

The marker stays in the message text, so the prefix opts the send in from **any** tab in that folder - the checklist is not limited to the Review tab. Sends from other workspaces and texts without the marker pass through unchanged.

## Install

```sh
python api-v4/build.py
```

Install `build/extensions-v4/extensions/review-desk.zip` in **Settings > Extensions**, or install the `studio-v4` product, which declares the dependency on foxxycode-api and loads it first. Click **Add #review** and send a request to try it.

## How it works

There is deliberately no activation-order dependency: the optional provider is resolved again on each send (`coddy.namespaces.get("foxxycode", { owner: "foxxycode-api" })`), and its `workspace` namespace replaces `coddy.workspace` when present. The submit hook honours `signal.throwIfAborted()` after the async digest call, and the slot re-renders on `coddy.tabs.onDidChange` so the action bar follows tab switches.

## Manifest

- `required_features`: `workspace.tabs.v1`, `ui.slots.v1`, `composer.submit`, `workspace.api`, `api.namespaces.v1`
- `permissions`: `ui.page`, `sessions.read`, `workspace.switch`, `context.submit`
- Files packaged: `manifest.json`, `main.js`

## Testing

`main.node.mjs` drives `activate` against a stub host: it asserts the tab's tool list, the marker prepending, that only matching workspace+marker sends attach context, that the digest is included when the provider exists, and that an aborted signal skips the attach.
