# Viber

Viber sends signed Bot API callbacks to Coddy. Coddy replies through `send_message`; for media sent back to Viber, it publishes a temporary download URL instead of uploading a multipart file.

![Viber webhook verification and temporary outbound media URL](preview.svg)

## Build and configure

1. In [the manifest](manifest.json), set `public_base_url` to the public **HTTPS origin of Coddy**, not the Viber API or a URL ending in the webhook path. If Viber serves incoming media from a separate CDN, set `trusted_media_hosts` as described below.
2. Set `VIBER_AUTH_TOKEN` in Coddy's `<home>/.env`. From the repository root, run `bash messenger-extensions/build.sh viber` and install `build/messenger-extensions/viber.zip` with the [shared build and install guide](../README.md#build).
3. Start or restart `coddy serve`. Register `https://<your-coddy-origin>/coddy/channels/viber/main/webhook` in Viber. Both this endpoint and the published media URLs must be reachable by Viber.
4. Send a message to the bot and then request a small file. Verify that Viber receives the text and can fetch the file. Send `/stop` to exercise the host's stop path.

## How messages move

- The host validates `X-Viber-Content-Signature` with HMAC-SHA256 and the bot token before invoking the guest. The adapter handles `message` callbacks, uses `message_token` as the incoming key, and acknowledges other events without dispatching a turn. It can pass along a quoted message and its attachments.
- Incoming media is fetched into Coddy's blob store. An unavailable or untrusted URL results in an attachment warning. The default trusted direct-media hostname is `chatapi.viber.com`; a nonempty `trusted_media_hosts` list replaces that default. Use comma-separated exact HTTPS hostnames without schemes or paths (HTTPS on port 443 only).
- Replies go to the callback sender through `POST https://chatapi.viber.com/pa/send_message`. For a file, the host snapshots the blob and issues a URL valid for ten minutes. The adapter supplies the URL to Viber as media, using `picture` for images and `file` for documents. Treat the URL as a temporary bearer capability.

## Permissions and limits

The manifest grants `channels.serve`, `channels.deliver`, `net.fetch`, `blobs`, and `kv`. The host's signed webhook body limit is 2 MiB. The declared outgoing limits are 6,000 text units, 50 MiB for documents and audio, and 26 MiB for video. This adapter does not poll and does not declare typing, edits, or interactive cards.

## Tests

From `messenger-extensions/`, run `go test ./viber`. Tests cover temporary URL publication, recipient selection, warnings for unavailable or untrusted media, and Viber error or missing-status responses. The [shared ZIP smoke test](../README.md#build) installs the package and invokes measurement; it does not register a live Viber webhook.
