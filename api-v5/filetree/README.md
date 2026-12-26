# FileTree

Browse workspace folders and preview files in a WASM panel.

![FileTree flow from workspace to read-only preview](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/filetree.zip`. Review the digest and permissions before enabling it.

In the console, use `/filetree` to focus the panel and Esc to return to the editor. Select a folder, open a text file and choose Back. Use Up for the parent folder and Refresh after external changes. Page Up and Page Down request rows from the WASM renderer.

This package requests `views.render`, `views.commands`, `workspace.read`. The local host reads up to 1,000 entries per directory, skips hidden names and symlinks, and previews up to 4 KiB. Remote CLI sessions cannot browse local files.

## Test

Run `go -C api-v5 test ./filetree` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
