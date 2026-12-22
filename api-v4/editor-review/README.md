# Native edit review

Optional API 4 example (`optional/editor-review.zip`). It routes `write`, `edit` and `apply_patch` tool calls into an embedding IDE, where the operator reviews a native diff, accepts or rejects it, and the IDE performs the version-checked save inside its own undo stack.

![Editor review bridge](preview.svg)

## Activation contract

An embedding IDE must provide `globalThis.coddyExampleEditor` **before** activation. In a regular browser the global is absent and `activate` returns immediately - the extension stays inactive and registers nothing.

The bridge object supplies:

- `workspace` - the absolute session folder; the extension binds to it with `coddy.workspace.bind`.
- `snapshot(workspace, path)` → `{text, version, dirty, exists}` - document state used as `readDocument`.
- `review(edit)` → `"accept"` or `"reject"` - shows `preview.before` / `preview.after` in the IDE's diff UI (`showDiff`).
- `compareAndSave({workspace, path, text, expectedVersion, undoGroup, signal, deadline})` - validates the workspace and path, checks the version, cancellation and deadline, and saves atomically in one native undo group; throws on conflict.
- `undo(workspace, group)` - reverses the requested group or throws when it cannot be undone.

## What the extension does

`coddy.ide.registerEditor("native", ...)` adapts each method:

- `applyEdit` checks the abort signal, that the workspace is unchanged, and that the 60 s review deadline has not passed **before** delegating; the IDE must repeat the same checks plus the version compare inside its write transaction.
- Every accepted save records its `undoGroup`, and the Extensions menu item **Undo Coddy edit** reverses the most recent one through `registration.undo`; reentrancy is guarded and the item does nothing if the workspace changed.
- `activate` returns `registration.remove`, so disabling unregisters the executor.

## Manifest

- `required_features`: `workspace.api`, `ide.editor`
- `permissions`: `tools.execute`, `workspace.switch`, `ui.page`
- `contributes.tool_executors`: `native` for `write`, `edit`, `apply_patch`, 60000 ms timeout
- Files packaged: `manifest.json`, `main.js`

## Testing

`main.node.mjs` implements a mock bridge and verifies: inactive without the global, reject/accept pass-through, deadline and version conflicts reject the save, undo reverses only saved groups, and repeated undo is a no-op once the group list is empty.
