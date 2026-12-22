# MAX Messenger

MAX connects a Coddy session to a direct dialog or group through the MAX Bot API. This is the adapter to use when the chat needs inline approvals, structured questions, live tool-step cards, and session controls as well as messages and files.

![MAX polling, admission, session dispatch, and platform delivery](preview.svg)

## Build and configure

From the repository root, run `bash messenger-extensions/build.sh max`. The resulting `build/messenger-extensions/max.zip` contains the WASM backend, manifest, and a public CA certificate. Follow the [shared build and install guide](../README.md#build), including the matching host revision. MAX 0.2.0 requires the corresponding host changes described in [MAX setup](../README.md#max-setup).

1. Put the MAX bot token in Coddy's `<home>/.env` as `MAX_BOT_TOKEN`. The default `base_url` is `https://platform-api2.max.ru`.
2. Install the ZIP and configure access for `max-messenger/main` under `extensions.channels`. Use host-side `admins` and explicit rules for the chats that should have access. The manifest's `admin_ids` is legacy and is not the host authorization policy.
3. Restart `coddy serve`. In an admitted chat, press the bot's Start button or send `/start`, then send a message. `/help` shows commands; `/stop` interrupts a running turn. An administrator can use `/model` or `/resume` to try the inline menus. Denied chats are silent, so check the channel ID and access policy if the bot does not respond.

## How messages move

- `GET /updates` uses a persistent marker. MAX journals pending updates before dispatch, replays them after a restart, and checks host admission before downloading files, executing commands, or applying card actions. `/stop` takes the host's immediate, access-checked path. The journal and cursor do not guarantee that an asynchronously accepted message survives a host crash.
- The adapter hands the host text and attachments, including quoted files. Replies use `/messages`; edits target an existing MAX message. File delivery requests an upload slot through `/uploads?type=file`, uploads the blob, then posts the attachment message. A message-only retry can reuse a saved upload; ambiguous posts are not blindly replayed.
- Permission and question cards are posted first; button selection or custom text answers later through `channel.answer`. Step cards get in-place updates and bounded, paged details. Intermediate text is enabled in the shipped manifest; reasoning is opt-in. Typing refreshes every four seconds using the group or remembered direct dialog ID.
- `/resume` is chat-scoped by default. Keep server-wide browsing and transcript publication restricted: a group history page is visible to the entire group. The [shared MAX setup](../README.md#max-setup) explains `resume_all`, pagination, and group history.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `channels.commands`, `net.fetch`, `blobs`, and `kv`. Network access is declared for `platform-api2.max.ru`, `iu.oneme.ru`, `i.oneme.ru`, `fu.oneme.ru`, `fd.oneme.ru`, and `oneme.ru`. The bundled certificate extends this package's trust only. An alternate API URL must be consistent with the manifest's network policy.

The manifest sets 4,000 text units and limits of 128 MiB for documents, 250 MiB for video, and 256 MiB for audio. It declares rate limits of two writes and 30 requests per second. Group access, administrative commands, workspace access, and permission routing are enforced by the host; a platform peer flag does not grant administrator privileges.

## Tests

From `messenger-extensions/`, run `go test ./max`. Tests cover admission and replay, quoted files, message-only upload retry, typing across guest instances, choices and history pagination, card answers, and bounded step details. The [shared ZIP smoke test](../README.md#build) also exercises the packaged MAX polling and service path with simulated updates.
