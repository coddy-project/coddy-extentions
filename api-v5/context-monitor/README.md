# Context Monitor

Track context window use above the prompt.

![Context Monitor flow from usage update to last 12 samples](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/context-monitor.zip`. Review the digest and permissions before enabling it.

In the console, use `/context` to focus the panel and Esc to return to the editor. Send a prompt and watch the percentage and recent samples update above the composer.

This package requests `views.render`, `views.commands`, `usage.read`. A session starts with no samples. The panel ignores updates with zero capacity. Closing the host clears the history.

## Test

Run `node --test api-v5/context-monitor/main.node.mjs` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
