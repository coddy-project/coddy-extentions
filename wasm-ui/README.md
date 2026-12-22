# WASM UI

Run a bundled WebAssembly calculation in the browser.

![WASM demo](preview.png)

*Extension UI rendered in Chromium with a test host and sample data.*

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c wasm-ui.zip manifest.json main.js module.wasm
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Open **Extensions > WASM demo**. The page displays `2 + 3 = 5`. It loads the binary with `coddy.assets.bytes`, instantiates it in the browser and calls the exported `add` function.

The binary ships with the example. There is no backend or compilation step. If activation fails, check that `module.wasm` is at the ZIP root and that the browser supports WebAssembly.

## Test

From the repository root, run `npm test -- wasm-ui/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
