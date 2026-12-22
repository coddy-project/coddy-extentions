# Stream tools

Inspect text deltas and toggle uppercase rendering in the browser.

![Stream processor](preview.png)

*Extension UI rendered in Chromium with a test host and sample data.*

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c stream-tools.zip manifest.json main.js
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Start a turn, then open **Extensions > Stream processor**. Inspect the frame count and the last original text delta with its context. Toggle uppercase off to pass subsequent text through unchanged.

`coddy.stream.transformText` operates on semantic text deltas. It does not parse raw SSE or change the history on the server. Keep the transform synchronous. The count and last frame live only for this activation.

## Test

From the repository root, run `npm test -- stream-tools/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
