# Local API

Send and cancel GET or POST requests from the Coddy server.

![Local API](preview.png)

*Extension UI rendered in Chromium with a test host and sample data.*

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c local-api.zip manifest.json main.js
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Open **Extensions > Local API**. Enter a URL that the Coddy server can reach, choose GET or POST and click **Send request**. For POST, supply JSON such as `{"limit": 2}`. The page displays the status and response body. Cancel aborts the active request; submitting again replaces it.

`127.0.0.1` means the Coddy server, not your browser. Use a test endpoint. The form does not add authentication. `coddy.net.fetch` buffers responses, does not follow redirects and limits requests to 30 seconds, 4 MiB up and 8 MiB down. Use it in an asynchronous handler, outside stream transforms.

```js
const response = await coddy.net.fetch("http://127.0.0.1:8080/api/status");
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const status = await response.json();
```

## Test

From the repository root, run `npm test -- local-api/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
