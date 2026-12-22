# Bitrix24 Chat Bots v2

This extension integrates Coddy with a Bitrix24 `imbot.v2` bot registered in `fetch` mode. It polls the portal for messages and replies through the portal's REST API. The Bitrix24 **incoming webhook** in the configuration is a credentialed portal URL that Coddy calls, not a callback Coddy hosts.

![Bitrix24 fetch-mode polling, persistent offset, and REST delivery](preview.svg)

## Build and configure

1. Configure a Bitrix24 chat bot in `fetch` mode and obtain its bot ID, bot token, and the portal's incoming-webhook URL. In [the manifest](manifest.json), replace the sample portal and REST user segment in `base_url`, keeping the `${BITRIX_WEBHOOK_TOKEN}` placeholder for the webhook token. Set `bot_id` to the registered bot ID; leave out the REST method name because the adapter appends it.
2. Set `BITRIX_BOT_TOKEN` and `BITRIX_WEBHOOK_TOKEN` in Coddy's `<home>/.env`. The bot token goes in the REST JSON body; the webhook token belongs to the URL path. Keep both out of the manifest and ZIP.
3. From the repository root, run `bash messenger-extensions/build.sh bitrix24`. Install `build/messenger-extensions/bitrix24.zip` with the [shared build and install guide](../README.md#build). Use `bitrix24/main` for host channel policy.
4. Restart `coddy serve`. Send a text message to the bot in an admitted dialog and check for a reply in that dialog. Ask Coddy to send a small file to exercise the outbound upload path. `/stop` interrupts a running turn.

## How messages move

- The adapter posts to `imbot.v2.Event.get` with a limit of 50. It dispatches `ONIMBOTV2MESSAGEADD` from non-bot users and uses the event ID as the incoming key. It saves Bitrix24's positive `nextOffset` under `bitrix-offset`; when `hasMore` is false it waits one second before polling again.
- Replies use `imbot.v2.Chat.Message.send` and the event's `dialogId` as the destination. Outgoing files use `imbot.v2.File.upload`; Coddy streams the blob as base64 into `fields.content`. The adapter checks the API response for an application error and a positive message ID.
- Incoming events are text-only in this adapter. Outgoing file support does not imply that incoming file or quoted attachment data is fetched.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `net.fetch`, `blobs`, and `kv`. It enables files and measurement and declares 4,096 text units plus 128 MiB each for documents, video, and audio. The Bitrix24 portal or proxy can impose lower request limits. The adapter does not provide webhooks, typing, edits, or interactive cards.

## Tests

From `messenger-extensions/`, run `go test ./bitrix24`. Tests verify that file upload uses host-streamed JSON without embedding credentials or expanding placeholders in user fields, and that delivery detects application errors. The [shared ZIP smoke test](../README.md#build) checks installation and measurement without a Bitrix24 account.
