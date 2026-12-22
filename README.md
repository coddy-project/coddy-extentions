# Coddy extensions

## API 4

See the [build and installation guide](api-v4/README.md) for all ten examples and the [Studio profile](api-v4/studio/product.json). They require a [Coddy build with API 4](https://github.com/coddy-project/coddy-agent/pull/887).

| Package | Examples |
| --- | --- |
| Studio | [Workbench](api-v4/workbench/), [Code and Cowork](api-v4/workspace-tabs/), [FoxxyCode API](api-v4/foxxycode-api/), [Review Desk](api-v4/review-desk/) |
| Optional UI | [Project Desk](api-v4/project-desk/), [Foxxy Context Optimizer](api-v4/foxxy-context-optimizer/), [Provider Studio](api-v4/provider-studio/) |
| Optional integrations | [Editor Review](api-v4/editor-review/), [Policy Lab](api-v4/policy-lab/), [Notice Inbox](api-v4/notice-inbox/) |

## Create a JavaScript extension

Start with [first-extension](first-extension/). It contains the two files an extension needs: a root `manifest.json` and one `main.js` ES module exporting `activate(coddy)`. No Node.js or build step is required.

1. Copy `first-extension` to your own folder. Change the manifest's `id`, `name` and `version`. Keep `api: 1` and `ui.entry: "main.js"`. Declare the API your package needs in `required_features`, and optionally a Coddy range in `engines.coddy`. The host checks both before importing your code.
2. Edit `main.js`. `coddy.ui.registerPage` adds a page to the Extensions menu. Its `mount` callback creates DOM elements and returns a function that removes them when the page closes. `activate` returns a cleanup function for the registration.
3. From inside your folder, create the archive.

   ```sh
   python -m zipfile -c first-extension.zip manifest.json main.js
   ```

4. In the running web UI, open **Settings → Extensions**, install the ZIP, inspect its digest and accept the risk to enable it. The page reloads. Open **Extensions → My first extension** and click the counter.
5. To update the code, remove the installed package, rebuild the ZIP, install it and approve its new digest. Disabling it reloads the page.

The files must sit at the ZIP root. Bundle dependencies into `main.js`; relative imports cannot resolve from its blob URL. Enable only code you trust: extensions run in the app origin and can call services from the Coddy server.

The [manifest schema](manifest.schema.json) documents compatibility declarations. Public TypeScript types live in [the coddy-agent repository](https://github.com/coddy-project/coddy-agent/blob/main/external/ui/src/ui/extensions/sdk.d.ts), and `coddy.host.info()` reports the host's SDK version, Coddy version and features.

| Example                                                | What to copy                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [dashboard-summary](dashboard-summary/README.md) | Dashboard toolbar anchor, a manually refreshed attention count and a field in Dashboard settings. |
| [notes-tasks](notes-tasks/README.md) | Edit and preview local Markdown, work with text files, open today's plan and check off tasks in a panel that follows the Coddy theme. |
| [first-extension](first-extension/main.js)             | Minimal manifest, page, DOM event and cleanup.                                                                                                                                                                                                     |
| [hello](hello/main.js)                                 | Separate HTML/CSS assets, a counter and the theme colours.                                                                                                                                                                                         |
| [local-api](local-api/main.js)                         | `coddy.net.fetch` for GET/POST, binary-capable transport and cancellation. `localhost` means the Coddy server.                                                                                                                                     |
| [stream-tools](stream-tools/main.js) | A semantic text-delta processor and a page showing the last delta; raw SSE stays an explicit escape hatch. |
| [workflow-tools](workflow-tools/main.js) | Navigation/step/turn events, a custom `demo__status` MCP card, and fields in ReAct loop and MCP servers settings. |
| [theme-lab](theme-lab/main.js) | Theme Lab repaints the app through `coddy.theme.parseColor` and `formatColor`: hue, saturation and lightness sliders shift every colour token, and Reset restores the theme. |
| [ocean-theme](ocean-theme/manifest.json) | A manifest-only `themes[]` entry adds an Ocean swatch and loads `ocean.css` when selected; removing the package restores the built-in dark theme. |
| [ok-coddy](ok-coddy/main.js) | The OK, coddy mini-chat drawer: a rubber duck with twelve tricks, canned replies, a ticket toggle and the `tricks`/`footer` hooks other extensions fill. |
| [ok-coddy-addon](ok-coddy-addon/main.js) | Targeted placement after `host/model`, `renameRow` and `hooks.invoke`, without whole-screen alters or DOM access to the panel. |
| [neuraldeep-onboarding](neuraldeep-onboarding/main.js) | An onboarding dialog that writes the provider, optional proxy and `neuraldeep/qwen3.6-35b-a3b` model through one `coddy.providers.upsert` call by name. |
| [neuraldeep-stability](neuraldeep-stability/main.js)   | A declarative Settings block that appears only in the `neuraldeep` provider row and renders `status.neuraldeep.ru/api/v2/uptime.json` through the server-side `coddy.net.fetch` proxy: current status, per-component uptime and daily history.     |
| [chat-comments](chat-comments/README.md)                | Comments on selected text in a conversation: the comments stay above the composer and go out with the next prompt as `<coddy-comment>` blocks on Enter or Send; the field itself stays clean. |
| [wasm-ui](wasm-ui/main.js) | Browser WebAssembly: `coddy.assets.bytes` loads `module.wasm` from the package and the page computes inside the browser. |
| [hive-replay](hive-replay/main.js) | A compact beehive replay of a chat's subagent runs: queen in the centre, at most twelve live cells, finished agents folding into one done-counter cell. |
| [coddy-cat](coddy-cat/README.md) | A 24x12 Coddy Cat that paces above the live status line inside the text width, then sits, grooms, stretches, looks around or dozes during a turn. |
| [sauron-eye](sauron-eye/README.md) | A lidless fiery eye over the chat whose pupil follows the transcript line being read or written. |
| [wasm-backend](wasm-backend/manifest.json) | API v2 `wazero` backend: a sandboxed agent tool, a custom review mode, effect metadata and permission defaults. |
| [debug-mode](debug-mode/manifest.json) | Manifest-only API v2 package: a custom Debug mode and prompt without any executable backend. |
| [scheduled-task](scheduled-task/manifest.json) | API v2 scheduler package: direct second-precision `schedule.run` calls without an LLM turn. |
| [telnet](telnet/manifest.json) | API v2 loopback Telnet channel: each line passes through `channel.message`, then an approved prompt uses an ordinary Coddy session. |
| [messenger-extensions](messenger-extensions/README.md) | Eight independent API 3 Go/WASM channels: MAX, Yandex Messenger, VK Teams, Viber, eXpress Bot API + BotX, `express-botx`, Bitrix24 and the custom-command example. Includes files, cards, retries, signed webhooks and real package builds. |

## Build an example

Most JavaScript or manifest-only examples need no compilation: put the files listed below at the ZIP root. For example, from `first-extension`:

```bash
mkdir -p ../build/extensions
python -m zipfile -c ../build/extensions/first-extension.zip manifest.json main.js
```

| Example | Files to put at the ZIP root |
| --- | --- |
| `dashboard-summary` | `manifest.json`, `main.js` |
| `notes-tasks` | Run `npm ci --ignore-scripts` and `npm run build:notes` at the repository root to bundle the Markdown preview into `build/extensions/notes-tasks.zip`. |
| `first-extension` | `manifest.json`, `main.js` |
| `hello` | `manifest.json`, `main.js`, `panel.html`, `style.css` |
| `local-api` | `manifest.json`, `main.js` |
| `stream-tools` | `manifest.json`, `main.js` |
| `workflow-tools` | `manifest.json`, `main.js` |
| `theme-lab` | `manifest.json`, `main.js`, `style.css` |
| `ocean-theme` | `manifest.json`, `main.js`, `ocean.css` |
| `ok-coddy` | `manifest.json`, `main.js`, `style.css` |
| `ok-coddy-addon` | `manifest.json`, `main.js` |
| `neuraldeep-onboarding` | `manifest.json`, `main.js`, `style.css` |
| `neuraldeep-stability` | `manifest.json`, `main.js`, `style.css` |
| `chat-comments` | `manifest.json`, `main.js`, `style.css` |
| `wasm-ui` | `manifest.json`, `main.js`, `module.wasm` |
| `hive-replay` | `manifest.json`, `main.js`, `style.css` |
| `coddy-cat` | `manifest.json`, `main.js`, `style.css` |
| `sauron-eye` | `manifest.json`, `main.js`, `style.css` |
| `wasm-backend` | `manifest.json`, `backend.wasm` |
| `debug-mode` | `manifest.json`, `debug.md` |
| `scheduled-task` | `manifest.json`, `backend.wasm` |
| `telnet` | `manifest.json`, `backend.wasm` |

For the seven messengers, install Go 1.26 or newer and clone [`coddy-agent`](https://github.com/coddy-project/coddy-agent) beside this repository. Use the [SDK revision tested in CI](messenger-extensions/README.md#build). From this repository's root:

```bash
bash messenger-extensions/build.sh
```

The packages land in `build/messenger-extensions/<name>.zip`. Append `max`, `yandex`, `vkteams`, `viber`, `express`, `express-botx`, `bitrix24` or `command-example` to build only that one.

Every ZIP has its manifest at the archive root. Install the chosen ZIP in **Settings → Extensions**, or name it in [`extensions.packages[]`](messenger-extensions/README.md#install-from-configyaml). The build does not enable the package.

For a local API, replace ordinary browser fetch with the SDK helper.

```js
const response = await coddy.net.fetch("http://127.0.0.1:8080/api/status");
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const status = await response.json();
```

Use this in an asynchronous UI handler or activation, not inside `transform`. Refresh a cache asynchronously if a stream processor needs network data. Requests are buffered, limited to 30 seconds, 4 MiB upload and 8 MiB download. Target authentication must be supplied explicitly; redirects are returned without following them.

The [short tutorial](https://github.com/coddy-project/coddy-agent/blob/main/docs/tutorials/first-extension.md) walks through the files. The [extension API reference](https://github.com/coddy-project/coddy-agent/blob/main/docs/features/extensions.md) covers assets, menu actions, theme colours, incoming data and the network contract.

To try the contribution APIs, package `workflow-tools/manifest.json` and `workflow-tools/main.js` from inside that folder with `python -m zipfile -c workflow-tools.zip manifest.json main.js`. After enabling it, edit **MCP card badge** in **Settings → ReAct loop** and use Save. Open **Extensions → Workflow events** and choose **Read saved badge**. A call of the MCP server `demo`, tool `status`, uses its custom card; its original details remain available underneath. See the API guide for matching other MCP tools.
