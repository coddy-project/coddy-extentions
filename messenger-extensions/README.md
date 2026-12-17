# Messenger extensions

These are independent API 3 WASM packages. Coddy supplies session management,
long-lived service supervision, attachment storage, delivery retries, webhook
verification and daemon management. These packages do not replace the built-in Telegram and Pachca gateways.

## Build

Install Python 3 and Go 1.26 or newer. Clone this repository and `coddy-agent`
side by side, then build from this repository's root:

```bash
git clone https://github.com/coddy-project/coddy-extentions.git
git clone https://github.com/coddy-project/coddy-agent.git

# Use the same API 3 revision as CI, even after the feature branch is deleted.
git -C coddy-agent fetch origin 80e5a3b6d57b9b0054166b9c6eefd70412c0bc2a
git -C coddy-agent switch --detach FETCH_HEAD

cd coddy-extentions
bash messenger-extensions/build.sh
bash messenger-extensions/test-packages.sh
```

The Go module resolves `sdk/messenger` from the sibling `coddy-agent` checkout.
The script creates one ZIP per platform under `build/messenger-extensions/`.
To build just one package, append its directory name:

```bash
bash messenger-extensions/build.sh max
```

For the manifest and JavaScript examples, see the [repository build guide](../README.md#build-an-example).
Each package contains `manifest.json` and its own `backend.wasm`; MAX also carries the public `mincifry-root.crt` certificate required to verify its TLS endpoints. Packages can be installed, enabled, replaced or removed independently of the others.

## Install from `config.yaml`

```yaml
extensions:
  packages:
    - path: ../build/messenger-extensions/max.zip
    - path: ../build/messenger-extensions/yandex.zip
    - path: ../build/messenger-extensions/vkteams.zip
    - path: ../build/messenger-extensions/viber.zip
    - path: ../build/messenger-extensions/express.zip
    - path: ../build/messenger-extensions/express-botx.zip
    - path: ../build/messenger-extensions/bitrix24.zip
    - path: ../build/messenger-extensions/command-example.zip
```

Paths are relative to the configuration file. A package is enabled by default;
set `enabled: false` to install it disabled. An existing different digest is
never replaced automatically. Start or restart `coddy serve` after editing the
package list.

Secrets belong in `<home>/.env`, not in the ZIP or in `config.yaml`. The agent
can create a package and add it to this list through the normal configuration
transaction. The store approves only the exact digest installed by that
transaction.

## Platforms

| Package | Incoming | Outgoing | Required settings and secrets |
| --- | --- | --- | --- |
| `max` | Long polling `GET /updates` with a persistent marker | Text, quoted files, uploads with message-only retries, edit, typing, inline cards, short step previews with paged details and intermediate text. Reasoning is available as an opt-in and is disabled by default. | `MAX_BOT_TOKEN`. Optional `base_url` and legacy `admin_ids`; current administrators come from the host's `extensions.channels` policy through `channel.admins`. The manifest declares the API, upload and download hosts and `backend.net.ca_file`. |
| `yandex` | Long polling `messages/getUpdates` with a persistent offset | `sendText` with `payload_id`, `sendFile` multipart, `getFile`, typing | `YANDEX_OAUTH_TOKEN`. Optional `base_url` override. |
| `vkteams` | Long polling `events/get` with a persistent event id | `sendText` with `request-id`, `sendFile`, file download, chat actions | `VK_TEAMS_TOKEN`. Optional `base_url` override. |
| `viber` | Signed callback at `POST /coddy/channels/viber/main/webhook` | `send_message` text/picture/file, media download | `VIBER_AUTH_TOKEN`; `public_base_url` in the manifest must be the public HTTPS origin of this Coddy instance. Set that same callback URL in Viber. |
| `express` | Signed Bot API callback at `POST /coddy/channels/express/main/webhook` | Direct BotX token request and `notifications/direct`, including file bodies | `EXPRESS_SECRET_KEY`; set `base_url` and `bot_id` in the manifest. The webhook JWT audience is the bot id. |
| `express-botx` | No polling; use the native `express` package when direct Bot API callbacks are needed | `lavr/express-botx` `/healthz` and `/api/v1/send`, including file bodies | `EXPRESS_BOTX_API_KEY`; `service_url` in the manifest. |
| `bitrix24` | `imbot.v2.Event.get` in `fetch` mode with a persistent offset | `Chat.Message.send` and `File.upload` | `BITRIX_BOT_TOKEN` and `BITRIX_WEBHOOK_TOKEN`; set `base_url` to the incoming-webhook URL and `bot_id` in the manifest. |
| `command-example` | No platform traffic | Custom `command-example-echo` (local answer) and `command-example-prompt` (normal session turn) | No secrets. Demonstrates `contributes.commands`. |

The two eXpress variants cover different transports: `express` implements the
signed Bot API callback plus direct BotX calls, while `express-botx` delegates
outgoing delivery to the separate `lavr/express-botx` service.

## Files and HTTP APIs

For media URLs from incoming messages, VK Teams, Viber and eXpress accept HTTPS on port 443 only. Set `trusted_media_hosts` in the channel settings to a comma-separated list of exact CDN hostnames, without schemes or paths. VK Teams always allows `api.myteam.mail.ru` in addition to this list. Viber defaults to `chatapi.viber.com` and eXpress to the hostname in `base_url`; for these two adapters a nonempty list replaces the default. Include the platform host if it also serves media. Blocked or missing files produce a warning instead of disappearing silently.

The native eXpress adapter sends files as data URIs and limits each outgoing file to 2 MiB. The separate `express-botx` adapter streams the base64 data through the host.

The channel contract carries text, quoted attachments and files in both
directions. Agent files are collected from session assets and `share_file`
artifacts. Incoming files are saved with unique names under
`.coddy/messenger/<session-id>/` in the session workspace. Files larger than a
channel's declared limit are refused before upload.

The generic extension HTTP API accepts bodies up to 128 MiB. Signed messenger webhooks accept up to 2 MiB. Large bodies are
passed to the guest as blob handles rather than base64. `net.fetch` also
supports `json_body` with host-side secret substitution and `json_blob`, which
streams a blob into one quoted `${BLOB_BASE64}` marker without holding the file
in guest memory.

Use `internal/wire.JSON` for message bodies and `wire.Marshal` for streaming templates. They preserve literal `${NAME}` in user text and filenames. Only trusted application fields should use `wire.Marker`.

`blob.publish` issues a short-lived public read capability for a snapshot that counts against the package quota. Viber uses it for
its URL-based file messages. The public origin is configured by the extension;
it is never inferred from an unverified request.

## Run as a daemon

Every channel runs inside the existing `coddy serve` supervisor:

```bash
coddy serve --daemon
coddy serve status
coddy serve restart
coddy serve stop
```

On Linux, `coddy serve install` installs and starts the systemd user service.
On Windows it registers the native Windows Service. A channel backend that
fails is restarted inside the worker after five seconds, and a failed worker is
restarted by the dispatcher.

## Implement another messenger

Use `sdk/messenger`. An extension implements `Serve` and `Send`; optional
interfaces add `SendFile`, `Webhook`, `Health`, `Edit`, `Typing`, `Ask` and
`Measure`. The host supplies polling/network calls, blob storage, idempotent
outgoing keys, retries, permission/question cards and session mirroring. A new
platform needs no Coddy core change: put its adapter beside a v3 manifest and
build it with the same command as these examples.

### Cards and files checklist

**Implementing `SendFile` or `Ask` does not enable the capability by itself.**
Set `features.files` for files, and set both `features.cards` and the relevant
`permissions_surface` or `questions_surface` for cards. Permission requests are
otherwise cancelled immediately, structured questions are unavailable, and an
outgoing file ends in a visible delivery warning.

**`Ask` only posts the card.** Its return value is an acknowledgement, not the
person's answer. Deliver the later button callback or custom text through
`Client.Answer`, which calls `channel.answer` with the same `ask_id` and `peer`.
The host waits for that separate operation until the answer or timeout. See
[`sdk/messenger/README.md`](https://github.com/coddy-project/coddy-agent/blob/80e5a3b6d57b9b0054166b9c6eefd70412c0bc2a/sdk/messenger/README.md) for the complete
manifest and callback example.

### Tool steps and intermediate messages

With `features.steps`, `channel.step` carries normalized tool-call states. `tool_call_id` identifies the card, `seq` orders updates and `message_key` links them to the accepted platform message. The host persists that relation, acknowledges duplicate states without another send and keeps only the newest state in the outbox. `/stop` settles unfinished calls as `cancelled`.

With `features.stream`, intermediate assistant text is buffered by `MessageID` and delivered through the ordinary delivery path after a tool boundary, 700 ms of quiet or the end of the turn. With `features.reasoning`, reasoning chunks additionally arrive with `format: "reasoning"`; MAX marks them with 💭. The final answer contains only text not already delivered.

MAX implements step cards, in-place updates, paged details and a 12-card turn budget in `max/steps.go`. Details are keyed by MAX message ID, not just tool call ID. The cache holds up to 24 cards and 64 KiB of encoded data, with up to 8 KiB of text per card. Older details expire. Card answers retain the chosen label. The polling loop retries transient keyboard edit failures separately from the answer.

MAX stores pending updates in `max-pending-updates` before dispatch. An asynchronous acknowledgement means the host accepted the message into memory. A crash after acknowledgement but before the turn runs can lose a message, even if a polling cursor or webhook acknowledgement has already advanced. The host keeps only the last 256 deduplication keys per live runner.

The host handles `/stop` acknowledgements for every adapter and reports whether an active turn was found. `StopMessage` supplies the incoming message key for idempotent acknowledgements. Text format `plain` is normalized to an empty value; MAX accepts only `markdown` and `html`. All packages optionally export `coddy_cancel` so the host can interrupt long-running dispatch without changing `coddy_invoke`. The bundled MAX root comes from the official `https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt`; its SHA-256 fingerprint is `D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31`. It extends trust only for this package and does not modify the system certificate store.

### Commands

With `features.commands` and the `channels.commands` scope, `channel.command` runs `/help`, `/start`, `/clear`, `/resume`, `/context`, `/model`, `/mcp`, `/goal`, settings commands and `contributes.commands` through the shared session manager. `kind:"options"` describes a menu with the command `name` and option ids; the adapter returns the selection through another `channel.command`.

`/clear` creates a new session without deleting the old one. `/resume` rebinds the conversation without moving history. Bindings persist in `channel-<channel>-sessions.json`, and switching is refused during an active turn. Contributed commands, `/model`, `/mcp`, `/resume` and `/clear` require an administrator from the host-side `extensions.channels` policy; `Peer.is_admin` is not an authorization decision.

For groups, `access: admins` limits prompts to host administrators and `users` adds an allowlist. Non-admins have read-only workspace access in both direct and group conversations. `require_workspace` disables fallback to the daemon directory. For groups and non-admins, permission requests go to every administrator's direct conversation and the first answer cancels the other cards, independently of the group's `presentation.cards` setting. MAX refreshes these administrators through `channel.admins` on each polling cycle.

Custom commands use `contributes.commands`: `message` answers locally, `prompt` uses the normal session turn and `mode` changes the session mode. MAX renders model and resume choices as inline buttons. Other adapters can use the same contract for their own commands. [`command-example`](command-example/) is the smallest working package with a local-answer command and a prompt command.

### MAX setup

MAX 0.2.0 requires the host changes in [coddy-agent#870](https://github.com/coddy-project/coddy-agent/pull/870). Upgrade the host before replacing the ZIP. The build instructions above pin the matching SDK. The channel id for the shipped package is `max-messenger/main`.

```yaml
extensions:
  channels:
    max-messenger/main:
      admins: ["42", "73"]
      default_access: deny
      resume_all: ["42"]
      chats:
        "-123":
          access: admins
          resume_all: ["73"]
```

By default, `/resume` lists sessions from the current chat. In this example, administrator `42` can browse all sessions in a direct message. Administrator `73` can do so in group `-123`. Everyone in the group can see replies. Group menus, confirmations and `/context` use session ids instead of titles because a title can contain the first message. Omit the group's `resume_all` to keep server-wide browsing out of the group.

MAX checks `channel.admitted` before downloading attachments, dispatching commands or applying callbacks. Denied chats receive no message. `/stop` uses the host's immediate path, which checks access itself. The MAX Start button sends `bot_started`. It uses the same host command as `/start`. Edit the Russian replies in `max/manifest.json` under `settings` and rebuild the package to change them.

`/resume` and `/model` show ten choices per page. MAX requests one `/resume` page from the host per click, including pages beyond the first 100 sessions. The host checks access again before MAX edits the original message. MAX paginates `/model` locally. If a search matches more than ten sessions, narrow it with an id prefix. In direct chats you can also search by title. A single match switches sessions.

After a successful `/resume`, MAX shows the latest messages in a direct chat. In a group the confirmation carries a button to publish history. Every click asks the host to check the reader's access again. The transcript is visible to the entire group once published. Administrators can also use `/history <session_id>` or `/history <session_id> 0` for the first page, newest messages first.

In a group with `presentation.steps: false`, the host sends one plain warning on the first tool failure of a turn, even with `cards: false`. The warning contains no command, path or tool output. Change `tool_failure_text` in the MAX channel settings to edit it. Use `approval_requested_text` for the separate notice when the host asks administrators for permission.

The host refreshes typing every four seconds (`limits.typing_interval_ms`). MAX sends `typing_on` to the group or the direct dialog id from the incoming message. The adapter keeps up to 512 dialog mappings in extension storage so separate WASM invocations can find them. When a turn ends, the host stops refreshing the indicator and MAX clears it.

### ABI reminders

- `channel.ask` and `channel.file` are operation names, not permission scopes. Use `channels.serve`, `channels.deliver`, `blobs`, `kv` and `net.fetch` as needed.
- Host-call results are wrapped in `data`: `blob.create` answers `{"data":{"handle":"blob_..."}}`. The Go SDK unwraps this automatically.
- `workspace` and `workspaces` accept absolute paths only. A relative path is refused before session creation, and the directory must already exist.
