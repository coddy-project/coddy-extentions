# eXpress via express-botx

This adapter delivers Coddy messages to eXpress through the separate `lavr/express-botx` service. It has no inbound transport: it does not poll, accept callbacks, turn a chat message into a prompt, or provide `/stop` from eXpress. For direct two-way Bot API integration, use [native eXpress](../express/README.md).

![Outbound-only eXpress BotX relay and health probe](preview.svg)

## Build and configure

1. Run the `lavr/express-botx` service with its own bot configuration. Coddy must be able to reach the service. In [the manifest](manifest.json), set `service_url` to its origin; the default is `http://127.0.0.1:8080`, which points to loopback as seen by the Coddy host. Use a trusted service endpoint and HTTPS if the key traverses a network.
2. Put the service API key in Coddy's `<home>/.env` as `EXPRESS_BOTX_API_KEY`. This is the relay's bearer credential, not the native eXpress bot secret.
3. From the repository root, run `bash messenger-extensions/build.sh express-botx` and install `build/messenger-extensions/express-botx.zip` with the [shared build and install guide](../README.md#build). The host channel ID is `express-botx/main`.
4. Start or restart `coddy serve`. To verify delivery in a host integration, invoke channel send for a test recipient with that channel ID and a `chat:<id>` conversation or an explicit peer target. Check the relay response and the target chat. Sending a message from eXpress to the bot does not exercise this adapter.

## How delivery works

- Health checks call `GET /healthz`. Text delivery posts `chat_id` and `message` to `POST /api/v1/send`. Both calls use `Authorization: Bearer` with the service API key.
- File delivery posts to `/api/v1/send` with a filename, optional caption, and base64 content streamed into the JSON body by Coddy from a blob handle. The WASM guest does not load the whole file.
- The adapter returns the first successful result's `sync_id` as the message key. Any application errors, an empty result list, or a missing key cause delivery to fail even when the HTTP response succeeded.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `net.fetch`, and `blobs`; no `kv`, command, or webhook permission is needed. It declares 6,000 text units and 128 MiB each for documents, video, and audio. The service or its proxy can impose a lower effective limit on the base64-expanded request. Typing, edits, and cards are not provided.

## Tests

From `messenger-extensions/`, run `go test ./express-botx`. Tests check the relay's multi-send response and rejection when a response contains errors alongside results. The [shared ZIP smoke test](../README.md#build) checks installation and measurement, not live relay connectivity.
