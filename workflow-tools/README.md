# Workflow tools

Track turn events and customize a demo MCP card.

![Workflow events](preview.png)

*Extension UI rendered in Chromium with a test host and sample data.*

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c workflow-tools.zip manifest.json main.js
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Set **MCP card badge** under **Settings > ReAct loop** and save. In **Extensions > Workflow events**, select **Read saved badge**. The page counts tab changes, completed steps and completed turns, with the eight most recent events first.

A call to `status` on the `demo` MCP server uses the custom card. The extension does not install that server. Toggle **Compact custom cards** under **MCP servers** to reduce padding. The original call details remain available.

## Test

From the repository root, run `npm test -- workflow-tools/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
