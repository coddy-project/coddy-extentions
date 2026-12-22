# VK Teams

VK Teams connects Coddy to chats through the Bot API. The adapter long-polls for messages and returns text or files, with a typing indicator while the host is working.

![VK Teams event cursor, media checks, and chat API calls](preview.svg)

## Build and configure

From the repository root, run `bash messenger-extensions/build.sh vkteams`. Install `build/messenger-extensions/vkteams.zip` with the [shared build and install guide](../README.md#build).

1. Add the bot credential to Coddy's `<home>/.env` as `VK_TEAMS_TOKEN`. The host substitutes it in the Bot API's `token` query parameter; don't copy authenticated URLs into logs or reports.
2. The default `base_url` is `https://api.myteam.mail.ru`. Set a trusted override or additional `trusted_media_hosts` in [the manifest](manifest.json) and rebuild if your deployment needs them. Use `vk-teams/main` for host channel policy.
3. Restart `coddy serve`, send a message in an admitted chat, and test a file and a reply. `/stop` asks the host to interrupt the current turn.

## How messages move

- `GET /events/get` passes `pollTime=25` and the saved `lastEventId`. Only `newMessage` events are dispatched; the adapter advances and persists its cursor as it handles events. A polling failure backs off for one second.
- Image, file, voice, and video parts can use `/files/download` by file ID or a trusted direct URL. Reply and forward parts are represented as message references. Permanently unavailable media adds a warning; other download errors are returned rather than silently dropping the attachment.
- `POST /messages/sendText` includes the `request-id` delivery key and an optional `replyMsgId`. `/messages/sendFile` uploads a multipart `file` and supports a caption. `/chats/sendActions` sends `typing` when active, with no explicit clear action.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `net.fetch`, `blobs`, and `kv`, and enables files, typing, and measurement. Direct media URLs must use HTTPS on port 443. `api.myteam.mail.ru` is always allowed for direct media; add only exact CDN hostnames, comma-separated, through `trusted_media_hosts`. A `base_url` override does not automatically add its host to the direct media list.

The host limits messages to 4,096 text units and documents, video, and audio to 128 MiB each. Cards, permission or question prompts, and edits are not declared.

## Tests

From `messenger-extensions/`, run `go test ./vkteams`. Tests cover token placement, the text request ID, multipart delivery, API errors, missing message IDs, direct-media hosts, missing media, and poll backoff. The [ZIP smoke test](../README.md#build) also invokes the installed adapter against a local test endpoint.
