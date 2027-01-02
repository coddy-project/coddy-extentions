# Coddy extensions

## Chat and workspace

- [Chat comments](chat-comments/) - Annotate selected text and send the comments with your next prompt.
- [Coddy Cat](coddy-cat/) - Watch a pixel cat walk above the status line during a turn.
- [Dashboard summary](dashboard-summary/) - Count waiting and failed sessions with one click.
- [Eye of Sauron](sauron-eye/) - Follow the current chat line and pending prompts with a pixel eye.
- [Hive replay](hive-replay/) - Replay subagent activity as a beehive and open individual transcripts.
- [Notes & Tasks](notes-tasks/) - Edit local Markdown, preview notes and check off daily tasks.
- [OK, coddy](ok-coddy/) - Open a live mini-chat with /btw side questions, an ask-mode subchat, diagnostics tickets and a rubber duck with 100 CSS tricks.
- [OK, coddy add-on](ok-coddy-addon/) - Add a disco trick and a composer shortcut to the duck panel.
- [Stream tools](stream-tools/) - Inspect text deltas and toggle uppercase rendering in the browser.
- [Workflow tools](workflow-tools/) - Track turn events and customize a demo MCP card.

## Appearance and providers

- [NeuralDeep setup](neuraldeep-onboarding/) - Configure a provider, proxy and model in one dialog.
- [NeuralDeep stability](neuraldeep-stability/) - See uptime history in the provider settings.
- [Ocean theme](ocean-theme/) - Add a dark blue theme to Appearance.
- [Theme Lab](theme-lab/) - Adjust the palette live and save color overrides.

## SDK examples and automation

- [Debug mode](debug-mode/) - Add a mode that asks for a diagnosis before edits.
- [First extension](first-extension/) - Register a page with a click counter.
- [Hello](hello/) - Load HTML and CSS assets and display live theme colors.
- [Local API](local-api/) - Send and cancel GET or POST requests from the Coddy server.
- [Scheduled task](scheduled-task/) - Run a WASM heartbeat without a model turn.
- [Telnet](telnet/) - Submit prompts through a loopback text socket.
- [WASM backend](wasm-backend/) - Expose a read-only tool and review mode.
- [WASM UI](wasm-ui/) - Run a bundled WebAssembly calculation in the browser.

## Messenger channels (API 3)

- [Bitrix24](messenger-extensions/bitrix24/) - Fetch bot events and send replies and files.
- [Command example](messenger-extensions/command-example/) - Compare a local command reply with a session prompt.
- [eXpress](messenger-extensions/express/) - Receive signed callbacks and reply through BotX.
- [eXpress BotX](messenger-extensions/express-botx/) - Send notifications through a BotX relay.
- [MAX](messenger-extensions/max/) - Exchange messages, files and interactive cards with a MAX bot.
- [Viber](messenger-extensions/viber/) - Receive signed webhooks and reply with text or media.
- [VK Teams](messenger-extensions/vkteams/) - Poll chat events and exchange messages and files.
- [Yandex Messenger](messenger-extensions/yandex/) - Poll bot updates and exchange text and attachments.

## Studio and integrations (API 4)

- [Code & Cowork](api-v4/workspace-tabs/) - Keep separate workspace tabs and chat histories.
- [Editor Review](api-v4/editor-review/) - Review, save and undo Coddy edits in a native IDE.
- [Foxxy Context Optimizer](api-v4/foxxy-context-optimizer/) - Limit tools per message and inspect context usage.
- [FoxxyCode API](api-v4/foxxycode-api/) - Share workspace helpers and a WASM digest method with other extensions.
- [Notice Inbox](api-v4/notice-inbox/) - Store scheduler reports locally without a messenger.
- [Policy Lab](api-v4/policy-lab/) - Try permission hooks and preview writes in a disposable workspace.
- [Project Desk](api-v4/project-desk/) - Browse chats by folder and switch between Code and Chat.
- [Provider Studio](api-v4/provider-studio/) - Customize onboarding and offer a local model endpoint.
- [Review Desk](api-v4/review-desk/) - Attach a review checklist to marked prompts.
- [Workbench](api-v4/workbench/) - Browse project history, tasks and file previews in workspace panels.

## Portable panels and recommendations (API 5)

- [Capture](api-v5/capture/) - Record a browser demo after a UI edit and preview it locally.
- [Context Monitor](api-v5/context-monitor/) - Track context window use above the prompt.
- [Demo Suggestion](api-v5/demo-suggestion/) - Offer to install Capture when a UI edit finishes.
- [FileTree](api-v5/filetree/) - Browse workspace folders and preview files in a WASM panel.
- [Flightdeck](api-v5/flightdeck/) - Watch tools, subagents and pending permission checks during a turn.
- [My Tasks](api-v5/human-tasks/) - Receive tasks from the agent and prepare replies in the composer.
- [Replay Theater](api-v5/replay-theater/) - Step through edits from the last completed turn.
