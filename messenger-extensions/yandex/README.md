# Yandex Messenger

This adapter uses the Yandex Messenger Bot API to receive chat messages by long polling and return Coddy replies, files, and typing updates. It does not need a public callback endpoint.

![Yandex offset polling, attachment retrieval, and replies](preview.svg)

## Build and configure

From the repository root, run `bash messenger-extensions/build.sh yandex`, then install `build/messenger-extensions/yandex.zip` using the [shared build and install guide](../README.md#build).

1. Add the bot's OAuth token as `YANDEX_OAUTH_TOKEN` in Coddy's `<home>/.env`. The adapter uses it in an `Authorization: OAuth` header.
2. The default `base_url` is `https://botapi.messenger.yandex.net`. Set a trusted override in [the manifest](manifest.json) and rebuild only when you need a different API origin. The channel key for host policy is `yandex-messenger/main`.
3. Restart `coddy serve`, send a message in an admitted chat, and look for the reply. Try an attached file or reply to a message with an image. `/stop` takes the host's immediate stop path rather than starting a model turn.

## How messages move

- The adapter requests `/bot/v1/messages/getUpdates/` with a 25-second long-poll timeout and a maximum of 100 updates. It skips robot senders and saves the next update offset under `yandex-offset` in extension KV. An API or transport polling failure backs off for one second.
- Files and images, including quoted attachments, use identifiers from the update to fetch `/bot/v1/messages/getFile`. Missing media adds an attachment warning instead of preventing the text from being delivered.
- `/bot/v1/messages/sendText/` carries the host's delivery key as `payload_id`. When the reply target is a numeric message ID, the adapter can pass `reply_message_id`. File delivery uses a multipart `document` part at `/bot/v1/messages/sendFile/`. Typing uses `/bot/v1/messages/sendTyping/` when active; there is no separate clear call.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `net.fetch`, `blobs`, and `kv`. It enables files, typing, and text measurement, with 6,000 text units and 128 MiB limits for documents, video, and audio. It does not declare interactive cards, permission or question surfaces, editing, or a command menu. Poll progress records acceptance by the host, not completion of a turn.

## Tests

From `messenger-extensions/`, run `go test ./yandex`. The fixtures cover delivery keys, multipart files, message IDs, typing, missing media, poll backoff, and literal text resembling a secret placeholder. The [ZIP smoke test](../README.md#build) installs the WASM package and sends a message against a local test endpoint.
