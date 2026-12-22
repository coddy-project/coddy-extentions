# My first extension

Register a page with a click counter.

![My first extension](preview.png)

*Extension UI rendered in Chromium with a test host and sample data.*

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c first-extension.zip manifest.json main.js
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Open **Extensions > My first extension**. Each click increments the counter. Close the page and open it again: the count starts at zero because it belongs to `mount`, not to the session.

To start your own extension, copy `manifest.json` and `main.js` into a new folder. Change the ID, name and version. Keep `api: 1`, `ui.entry` and `ui.pages` for this page. `activate(coddy)` registers it; the function returned by `mount` removes the button and the one returned by `activate` removes the registration. No build step is needed. See the [schema](../manifest.schema.json) and [tutorial](https://github.com/coddy-project/coddy-agent/blob/main/docs/tutorials/first-extension.md).

## Test

From the repository root, run `npm test -- first-extension/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
