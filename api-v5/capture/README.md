# Capture

Record a browser demo after a UI edit and preview it locally.

![Capture flow from a ui edit finishes to stop and preview](flow.svg)

## Try it

Use Python 3, Go 1.27.5 and a Coddy build with [API 5](https://github.com/coddy-project/coddy-agent/pull/938). From the repository root run `python api-v5/build.py`. In **Settings > Extensions**, install `build/extensions-v5/capture.zip`. Review the digest and permissions before enabling it.

Open a Web UI session. After an agent edit to a UI file such as app.tsx, choose Record demo and select a screen or window. Stop recording, then save or discard the preview before leaving the view.

This package requests `views.recommend`, `changes.read`. Use a browser that supports screen sharing and MediaRecorder. The host asks for a source on each recording. No audio or upload. Recording ends at two minutes or about 100 MiB. Check the preview for private data.

## Test

Run `node --test api-v5/capture/main.node.mjs` from the repository root. See the [API 5 guide](../README.md) for cross-repository checks.
