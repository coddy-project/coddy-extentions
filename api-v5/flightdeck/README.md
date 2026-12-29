# Flightdeck

Watch tools, subagents and pending permission checks during a turn.

![Flightdeck flow from tool starts to check resolved](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/flightdeck.zip`. Review the digest and permissions before enabling it.

In the console, use `/flightdeck` to focus the panel and Esc to return to the editor. Ask the agent to read a project file. Observe the tool count and recent events. If the agent starts a subagent, its name remains visible until it finishes or fails.

This package requests `views.render`, `views.commands`, `activity.read`, `agents.read`, `usage.read`. The panel shows seven recent events. If it misses part of the event stream, it clears the old activity, marks the history incomplete and counts only events observed from then on. The remote CLI receives fewer event types. Approve requests in the ordinary host prompt.

## Test

Run `node --test api-v5/flightdeck/main.node.mjs` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
