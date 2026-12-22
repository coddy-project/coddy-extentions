# Telnet channel

Submit prompts through a loopback text socket.

![127.0.0.1:2323 to channel.message to Session prompt](preview.svg)

## Install

From this folder, build the API 2 package:

```sh
python3 -m zipfile -c telnet.zip manifest.json backend.wasm
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Start `coddy serve` with the extension enabled. On the same host run `telnet 127.0.0.1 2323` and enter a line. The backend returns `{"prompt":true}` so the host can submit the line to a Coddy session subject to its channel policy. A real prompt can use a configured model.

The example requires `channels.listen`. Keep the listener on loopback. Telnet is plaintext; do not expose this port or send secrets. Check that the port is free before starting the server.

## Test

From the repository root, run `npm test -- telnet/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
