# Demo Suggestion

Offer to install Capture when a UI edit finishes.

![Demo Suggestion flow from ui edit to approve digest](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/demo-suggestion.zip`. Review the digest and permissions before enabling it.

Open a Web UI session. Leave Capture uninstalled. After a successful UI edit in a browser with screen sharing, select capture.zip from the card. Review the ID, permissions and digest. Approve the package and click Record demo to open the browser picker.

This package requests `views.recommend`, `changes.read`. The card needs a local Capture ZIP. It stays hidden if Capture is already enabled or screen sharing is unavailable. Installing the ZIP leaves it disabled until approval.

## Test

Run `node --test api-v5/demo-suggestion/main.node.mjs` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
