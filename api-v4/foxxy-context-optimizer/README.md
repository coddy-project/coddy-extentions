# Foxxy Context Optimizer

Optional API 4 example (`optional/foxxy-context-optimizer.zip`). It reshapes which tools and which system prompt each sent message carries, and adds a per-session token panel to inspect the result.

![Optimizer decision tree](preview.svg)

## What it changes per send

`coddy.composer.beforeSubmit` classifies every outgoing message:

- **`#chat` prefix, or a send from Project Desk's Chat tab** - `ctx.tools.disableAll()` removes every tool and the `light-chat` prompt profile applies: no inherited prompt, no skills list, no tool instructions, just a plain conversation prompt.
- **`#lookup` prefix** - `ctx.tools.allowOnly(read, grep, glob)` offers the three read-only tools and the `lookup` profile instructs cited, read-only answers.
- **Any other send** - the `focused-code` profile applies: it inherits the host prompt and skills but drops tool instructions, telling the model to discover missing tools with `tool_search` first.

Prefixes stay in the message text. All rules live in this package: unloading it restores the host defaults.

## Tool catalog policy

`coddy.tools.configureCatalog` switches the catalog to `strategy: "lazy"` with `read`, `grep`, `glob` always included and `tool_search` as the discovery tool - a search result adds the found schema to the next request of the turn. `coddy.tools.describe` also gives the three readers shorter descriptions with `compactSchema: true`. Loading a schema on demand can cost an extra model call and changes prompt-cache reuse.

## Context panel

A `workspace.right` slot (weight 90, title **Context**) shows, for the current session: window usage, tool-definition + MCP estimate, system-prompt and skills estimates (from `coddy.context.breakdown`), and session totals - input, cached input and output tokens (from `coddy.context.cacheStats`). Estimates come from the extension's own counts; totals come from provider usage reports; an unavailable counter shows a dash. The panel refreshes on `tabChanged` and `turnEnded`, or via its **Refresh** button, and localizes English/Russian.

## Try it

```sh
python api-v4/build.py
```

Install `build/extensions-v4/optional/foxxy-context-optimizer.zip` alone or alongside Project Desk. Send *"Find the tool that lists a project tree"* in Agent mode, then open **Context** on the right after the reply. Compare `#lookup ...` and `#chat ...` sends; disable the extension and reload to compare with the default catalog.

## Manifest

- `required_features`: `context.policy.v1`, `composer.submit`, `ui.slots.v1`
- `permissions`: `context.manage`, `context.submit`, `sessions.read`, `ui.page`
- Files packaged: `manifest.json`, `main.js`
