# WASM backend

Expose a read-only tool and review mode.

![WASM review to demo_echo to hello from wasm](preview.svg)

## Install

From this folder, build the API 2 package:

```sh
python3 -m zipfile -c wasm-backend.zip manifest.json backend.wasm
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Select **WASM review** and ask the model to call `demo_echo`. The sample returns the fixed text `hello from wasm` with `data.ok` set to true, regardless of input. The tool also appears in Agent and Plan modes.

The `demo/review` mode inherits Ask and lists only `demo_echo`. The tool declares a read effect and requests no additional confirmation. The host runs `backend.wasm` through wazero using ABI 1. The manifest ID is `demo`.

## Test

From the repository root, run `npm test -- wasm-backend/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
