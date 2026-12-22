# ОК, кодди

Open a mini-chat with a rubber duck that performs tricks.

![Open drawer to Pick a trick to Duck performs](preview.svg)

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c ok-coddy.zip manifest.json main.js style.css
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Use **OK, coddy** beside the composer to open the duck panel. Pick a trick or type a message for a canned reply. **Send a ticket** simulates a ticket in the drawer; it does not contact a support service.

The extension reads the current session through `sessions.read`. It exposes `ok-coddy/tricks` and `ok-coddy/footer` so [the add-on](../ok-coddy-addon/) can contribute controls without editing the panel DOM.

## Test

From the repository root, run `npm test -- ok-coddy/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
