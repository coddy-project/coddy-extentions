# FoxxyCode API

API 4 example, part of the Studio product (`extensions/foxxycode-api.zip`). A headless extension: it adds no controls, it only publishes a shared API namespace that other extensions can consume, backed partly by a WASM method.

![FoxxyCode API namespace](preview.svg)

## What it publishes

`coddy.namespaces.register("foxxycode", ...)` exposes seven entries:

- `foxxycode.workspace.current`, `.listRecent`, `.pickFolder`, `.relativize`, `.lastSession`, `.open` - aliases forwarding to the real `coddy.workspace.*` host API.
- `foxxycode.crypto.sha256` - delegated to the WASM backend's `sha256` method, which returns the lowercase hex SHA-256 digest of its single string argument.

Consumers obtain it with `coddy.namespaces.get("foxxycode", { owner: "foxxycode-api" })` (review-desk does this). `activate` returns `registration.remove`, so disabling the extension unpublishes the namespace.

## The WASM backend

`main_wasip1.go` is compiled to `backend.wasm` at packaging time (`GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared`). It implements ABI 1: the host writes the request into linear memory via `coddy_alloc` and calls `coddy_invoke`. The module accepts `{"operation":"api.call","payload":{"method":"sha256","args":["<text>"]}}` and answers with a JSON string containing the hex digest; any malformed input returns `null`. It is stateless and makes no host calls.

## Install

```sh
python api-v4/build.py
```

Install `build/extensions-v4/extensions/foxxycode-api.zip` in **Settings > Extensions**, or install the `studio-v4` product - its generated profile pins the SHA-256 digest and declares `review-desk` dependent on this package, so it loads first.

## Manifest

- `required_features`: `api.namespaces.v1`, `api.methods.v1`, `workspace.api`
- `permissions`: `api.publish`
- `contributes.api_methods`: `sha256`
- `backend`: `wazero`, entry `backend.wasm`, ABI 1
- Files packaged: `manifest.json`, `main.js`, `backend.wasm`

## Testing

`main.node.mjs` checks that activation registers exactly the seven entries and that disposal removes the namespace. The Go unit suite (`go -C api-v4 test ./...`) and `api-v4/test-packages.py` call the compiled method through wazero.
