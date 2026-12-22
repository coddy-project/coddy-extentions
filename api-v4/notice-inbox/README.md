# Local notice inbox

Optional API 4 example (`optional/notice-inbox.zip`), backend only. It contributes a `messenger`-driver channel that receives scheduler notices and stores them in the extension's local KV storage - no network, no external transport, no incoming conversations.

![Notice inbox flow](preview.svg)

## What it contributes

`contributes.channels` declares the channel `local` with driver `messenger` and `features.notice: true`, so the full channel id is `notice-inbox/local`. The WASM adapter is built on `github.com/EvilFreelancer/coddy-agent/sdk/messenger` (the sibling checkout pinned by `api-v4/go.mod`) and implements:

- `Serve` - an idle loop sleeping 5 s per iteration; the channel only ever delivers outbound messages.
- `Send` and `Notice` - both persist the message with `c.KVPut` under the key `piece-<sha256(conversation + "\x00" + key)>` and return it as `MessageKey`. Retrying the same conversation/key pair overwrites the same record; separate pieces of a report land under distinct keys.

Stored pieces live in `CODDY_HOME/extension-data/notice-inbox/kv-global.json` as plain JSON, capped at 1 MiB total. Use sample data only.

## Configure a route

Run `python3 api-v4/build.py` from the repository root and install `build/extensions-v4/optional/notice-inbox.zip` under **Settings > Extensions**. Enable the extension, then add a route for an existing user scheduler job in `config.yaml` and restart `coddy serve`:

```yaml
extensions:
  channels:
    "notice-inbox/local":
      scheduler_notices:
        - job: daily
          user_id: "42"
```

Run the job, then inspect `kv-global.json` to see the delivered pieces.

## Implementation

`main_wasip1.go` imports the host through `//go:wasmimport coddy host_call`, wires it with `messenger.ConfigureHostCall`, and exports the ABI 1 pair `coddy_alloc` / `coddy_invoke` provided by the SDK. Packaging compiles it with `GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared` into `backend.wasm` (wazero runtime).

## Manifest

- `permissions`: `channels.serve`, `channels.deliver`, `kv`
- `contributes.channels`: id `local`, driver `messenger`, feature `notice`
- `backend`: `wazero`, entry `backend.wasm`, ABI 1
- Files packaged: `manifest.json`, `backend.wasm`

## Testing

Run `node --test api-v4/notice-inbox/main.node.mjs` to check the channel and permissions. After building, `python3 api-v4/test-packages.py` invokes `channel.notice` on the built package through wazero - sending keys `a`, `a`, `b` - and asserts the KV file holds exactly two distinct pieces, proving idempotent overwrites.
