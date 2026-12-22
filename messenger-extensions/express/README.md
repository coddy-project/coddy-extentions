# eXpress Bot API and BotX API

The native eXpress adapter receives signed Bot API callbacks and sends replies directly through BotX. It does not depend on the separate [express-botx relay](../express-botx/README.md).

![eXpress callback, host verification, and direct BotX delivery](preview.svg)

## Build and configure

1. Set `base_url` to your eXpress server and `bot_id` to the registered bot ID in [the manifest](manifest.json). Set `EXPRESS_SECRET_KEY` in Coddy's `<home>/.env`.
2. From the repository root, run `bash messenger-extensions/build.sh express`. Install `build/messenger-extensions/express.zip` with the [shared build and install guide](../README.md#build). The host channel key is `express/main`.
3. Start or restart `coddy serve`. Configure the eXpress bot to send callbacks to `https://<your-coddy-origin>/coddy/channels/express/main/webhook`. The eXpress server must be able to reach that endpoint; `base_url` is the remote BotX origin, not the callback origin.
4. Send a message to the bot and verify that it replies in the same conversation. Try a small attachment and `/stop`. If callbacks are refused, check the configured bot ID, the shared secret, and the callback URL before troubleshooting BotX delivery.

## How messages move

- Coddy checks the JWT in `Authorization` with HS256 and requires an audience matching `bot_id`. The adapter uses the callback's `sync_id` as the incoming key, handles `/stop` immediately, and hands the host other messages asynchronously. Inline attachment data and trusted remote media can be stored as blobs; unavailable attachments leave a warning. Quoted content can carry its own attachments.
- The adapter asks the host to sign the bot ID for `GET /api/v2/botx/bots/{bot_id}/token`. It caches the issued token in extension KV and uses it for `POST /api/v4/botx/notifications/direct`. It refreshes a rejected token on the authentication failure path, not on unrelated application errors.
- Outgoing files are data URIs sent with the direct notification. For larger transfers, the [relay adapter](../express-botx/README.md) uses a different, outbound-only transport.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `net.fetch`, `blobs`, `kv`, and `crypto.hmac`. The signed callback body is limited to 2 MiB. The manifest declares 6,000 text units and 2 MiB per outgoing document, video, or audio file; the adapter also bounds its blob read. No polling, typing, editing, or interactive cards are implemented.

Remote attachment URLs must be HTTPS on port 443. The default trusted hostname comes from `base_url`; a nonempty `trusted_media_hosts` replaces it. Use a comma-separated list of exact hostnames and include the platform host if it also serves media.

## Tests

From `messenger-extensions/`, run `go test ./express`. Tests cover token acquisition and refresh, application-error handling, media restrictions and warnings, and bounded outgoing file reads. The [shared ZIP smoke test](../README.md#build) checks package installation and measurement without contacting eXpress.
