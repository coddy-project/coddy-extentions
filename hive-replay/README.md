# Hive replay

Replays a conversation's subagent runs as a compact beehive: the orchestrator (the session that owns the tasks) is the queen in the centre cell, each agent gets one of at most twelve live cells around her, and every future agent is shown as a larva until its spawn hatches it into a worker bee — or a Goal drone for `goal-verifier`. Finished agents fold into the single done-counter cell, so the comb never grows past fourteen objects however long the conversation ran. Spawn, return and peer message flights animate between queen, workers and peers.

Open it from the bee button in the chat header or the Extensions menu. Playback, scrubbing, milestone chapters, jump-to-agent, fit/follow camera, zoom and pan are built in; clicking a bee (or "Show transcript") opens that subagent's transcript.

## Screenshots

Early replay in fit mode: larvae before their spawns, live workers around the queen, and the done-counter cell that finished agents fold into.

![Early replay: larvae, live workers, the queen and the done counter](screenshots/replay-early.png)

End of a 5,390-event replay on a narrow panel: one live bee remains, the other 304 finished agents have folded into the counter cell.

![End of the replay: one live bee and 304 folded agents](screenshots/replay-end-narrow.png)

## Install

From this folder, archive the three files at the ZIP root:

```bash
python -m zipfile -c hive-replay.zip manifest.json main.js style.css
```

In the running web UI, open **Settings → Extensions**, install the ZIP, inspect its digest and accept the risk to enable it. To update, remove the installed package, rebuild the ZIP, install it and approve the new digest.

## Compatibility and permissions

API 1 UI extension. It declares `ui.pages` and `sessions.normalized` in `required_features`, and the `ui.page` + `sessions.read` permissions: it lists the current conversation's tasks and reads subagent transcripts to replay them. It runs no backend and makes no network requests of its own.

## Known limitations

- Peer flights appear only where the transcript exposes `subagent_message` sends or delivered `subagent_peers` mail; many conversations have none.
- A queued task that never started stays a larva for the whole replay (the pool refuses rather than queues today, so this is anticipatory).
- Opening a transcript from a bee navigates to the child chat; the slide-over panel itself is closed by the host UI navigation, not by the extension.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Package identity, permissions and compatibility declarations. |
| `main.js` | The whole extension: model (beats, lifecycle, live-pool slots), layout, rendering and controls. Model helpers are exported for `test/examples.test.ts`. |
| `style.css` | Panel, controls, legend and cell styling. |
