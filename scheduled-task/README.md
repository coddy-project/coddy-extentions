# Scheduled WASM task

Run a WASM heartbeat without a model turn.

![Every 10 seconds to schedule.run to {"ok":true}](preview.svg)

## Install

From this folder, build the API 2 package:

```sh
python3 -m zipfile -c scheduled-task.zip manifest.json backend.wasm
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Enable the scheduler on the host and start `coddy serve` with the package enabled. The `heartbeat` schedule calls the backend every ten seconds with `{"source":"scheduled-task"}` and a five-second timeout.

The `schedules.run` permission allows direct execution without a prompt or model turn. The sample returns a fixed acknowledgment. Do not expect a chat reply. Disable the package to stop the heartbeat.

## Test

From the repository root, run `npm test -- scheduled-task/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
