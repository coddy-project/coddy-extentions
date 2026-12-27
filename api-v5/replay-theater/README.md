# Replay Theater

Step through edits from the last completed turn.

![Replay Theater flow from first edit to previous or next](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/replay-theater.zip`. Review the digest and permissions before enabling it.

In the console, use `/replay` to focus the panel and Esc to return to the editor. Ask the agent to edit a file twice using the editor in one turn. After completion, choose Next and Previous to compare the changes.

This package requests `views.render`, `views.commands`, `changes.read`, `workspace.read`. The panel holds up to 128 edits in memory. If the panel misses the start of a turn or loses events during that turn, it reports an incomplete history and waits for the next turn. A preview may be truncated. Shell and manual edits stay outside the editor feed. Browsing never changes files.

## Test

Run `node --test api-v5/replay-theater/main.node.mjs` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
