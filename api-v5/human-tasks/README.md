# My Tasks

Receive tasks from the agent and prepare replies in the composer.

![My Tasks flow from agent assigns to review draft](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/human-tasks.zip`. Review the digest and permissions before enabling it.

In the console, use `/my-tasks` to focus the panel and Esc to return to the editor. Start a new session and ask the agent to call human_tasks_assign with the title Choose name. Enter a reply, review the draft, then send it. The agent can call `human_tasks_list` without arguments to see every open task or `human_tasks_withdraw` with the exact title. Each update checks the stored version and retries a conflicting write up to seven times.

This package requests `views.render`, `views.commands`, `views.draft`, `kv`. Up to five distinct titles per session. The task title identifies the reply even when the list order changes. If the task list changes during input, the host preserves the unconfirmed text for recovery. A confirmed reply stays in the composer until you send it. Remote CLI sessions cannot use local task storage.

## Test

Run `node --test api-v5/human-tasks/main.node.mjs` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
