# Coddy Cat

A 24x12 CSS-pixel cat that lives in the gap above Coddy's live status line. While a turn is active it walks back and forth inside the width of the status text, stops to sit, licks a raised paw, washes its face, stretches, looks around or dozes with closed eyes and two drifting Zs. It hides when the turn is idle, waits for permission or a question, or when no room is left above the line.

![Coddy Cat demo](screenshots/coddy-cat-demo.gif)

*A live turn on stock Coddy: walk, sit, walk, groom (dark, 1280x900).*

## Screenshots

| State | Screenshot |
| --- | --- |
| Walking above the live line (dark, 1280x900) | ![Coddy Cat walking](screenshots/coddy-cat-walk-dark-1280.png) |
| Grooming a raised paw (dark, 1280x900) | ![Coddy Cat grooming](screenshots/coddy-cat-groom-dark-1280.png) |
| Dozing with Zs (dark, 1280x900) | ![Coddy Cat dozing](screenshots/coddy-cat-doze-dark-1280.png) |
| Sitting (light, 1280x900) | ![Coddy Cat sitting in light theme](screenshots/coddy-cat-sit-light-1280.png) |
| Grooming on a phone (dark, 390x844) | ![Coddy Cat grooming on a phone](screenshots/coddy-cat-groom-dark-390.png) |

Captures are from stock Coddy 1.5.18 on an isolated home with a seeded kitchen-ledger session and a slow streamed mock answer keeping the live turn open. No model was called.

## Install

From this folder, put `manifest.json`, `main.js` and `style.css` at the ZIP root:

```powershell
python -m zipfile -c coddy-cat.zip manifest.json main.js style.css
```

Open **Settings → Extensions → Install ZIP**, choose `coddy-cat.zip`, inspect the digest, press **Enable** and accept the risk warning. To update, remove the installed package, rebuild the ZIP, install it again and approve the new hash.

## How it works

`activate(coddy)` opens one free-floating overlay with `coddy.ui.openOverlay({ id: "coddy-cat", mount })`. The overlay is a fixed `div.pc-cat` holding a 24x12 canvas with `pointer-events: none`, so it takes no clicks and changes neither the transcript nor the composer. The cleanup function returned by `mountCoddyCat` cancels the animation frame and removes the box.

Every animation frame reads `coddy.nav.currentRoute()` and draws only when its branch is `session`; Settings, Extensions, History, Scheduler, Docs, Statistics, the onboarding screens and other rail routes hide the overlay instead of letting it draw over open menus. Hosts without `nav.currentRoute` fall back to the previous chat-only behavior. The frame then polls `coddy.chat.status()` and reads the visible live status phrase from `[data-testid="typing-dots"]` (`.typing-dots-status`, `.typing-dots-status-verb`). Finished summaries, `tasks-only` rows and the empty idle slot are ignored. The cat is shown only while `turnActive` is true and `activity` is one of `thinking`, `writing`, `tool`, `waiting` or `preparing`, with no pending permission or question. If the live line scrolls out of the chat viewport or its text is shorter than 24 px, the cat hides.

`placeCat()` limits the horizontal track to the live status text itself: `minX` is the text's left edge, `maxX` is its right edge minus 24, and the top keeps a 1 px lift above the text. At either end the cat pauses for 280 ms, turns and walks back, so it never drifts into the empty half of the column and stays inside the glyph gap between two transcript lines.

### Behaviour and events

The sprite has seven poses in one 24x12 palette: `walk`, `sit`, `groom` (4 frames), `wash` (4 frames), `stretch` (2), `look` (2) and `doze` (2). Open eyes blink in place; `doze` and the closed-eye `wash` frames keep their own closed eye.

| Action | Duration | What it does |
| --- | --- | --- |
| `walk` | until the next rest | 4-frame gait across the status text, tail sway, blink; 280 ms pause and turn at an edge |
| `sit` | 0.90-1.50 s | Stops, sits with tail curled on the floor, blinks |
| `groom` | 1.45-2.20 s | Lifts a front paw to the muzzle and licks it; tongue pixels flick |
| `wash` | 1.15-1.75 s | Wipes the cheek, eye and ear with a paw; eyes close mid-wash |
| `stretch` | 0.70-1.00 s | Lowers the front, raises the rump and tail, extends both front paws |
| `look` | 0.42-0.65 s | Stands alert and swishes the tail |
| `doze` | 1.80-2.80 s | Closed eyes and two floating `z` marks |

- The first rest starts 1.3-2.8 s after the cat appears. After a rest the cat walks for 1.7-4.0 s before the next rest.
- Rest choice is weighted by activity (`thinking`: groom 28, sit 24, wash 18, stretch 12, look 10, doze 8; `waiting` raises doze to 24; `tool` and `writing` raise look to 36/30). A rest action never repeats twice in a row while another action is available.
- Changing `activity` while walking triggers a short alert `look` (380-560 ms, 900 ms cooldown) and then resumes the walk. An activity change does not interrupt a rest already in progress.
- Resting cats are stationary: clamping to a changing status width never drags them sideways. While walking, `advanceWalker` supplies the 4-frame gait; during a rest, `poseFrameIndex` picks the pose frame from the elapsed rest time.
- The constant `prefers-reduced-motion` is deliberately not obeyed as a freeze: the walking, grooming and dozing are the extension's whole purpose.

## Compatibility and permissions

- Manifest API 1, id `coddy-cat`, version `1.0.1`; `permissions: ["ui.page"]`, `required_features: ["ui.pages"]`; no backend, no network requests, no settings.
- Verified against stock Coddy 1.5.18 in an isolated home via Playwright: a live `Writing the answer` turn at 1280x900 and 390x844, dark and light themes, showed `walk`, `groom`, `doze`, `look` and `sit` over real live status lines with no page errors. `wash` and `stretch` are covered by the palette/frame tests and the deterministic prototype runs. The unit tests also run under the repository's 1.4.23 host stub.
- Live Coddy 1.5.18 route check with the fixed overlay: on `#/s/<session>` the 24x12 cat is visible during `Running a command` and inside the status text, changing `location.hash` to `#/settings/extensions` hides it (`hidden: true`), and returning to the session shows it walking again with no page errors.
- Registered in `test/examples.test.ts` (activation plus three named tests) and in the root README example index and ZIP table.

## Known limitations

- DOM selectors are Coddy's internal markup: `[data-testid="typing-dots"]`, `.typing-dots-status`, `.typing-dots-status-verb`. If they change, the cat simply finds no live line and stays hidden.
- The cat hides when the live line is off-screen, the status text is narrower than 24 px, or the available gap above it cannot fit 12 px.
- Timing, weights and durations are constants in `main.js`; there is no settings page yet.
- `prefers-reduced-motion` does not pause the animation (see above).
- The overlay is part of the web UI only; it does not draw in the console TUI.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | API 1 package: id `coddy-cat`, `ui.entry: main.js`, `ui.styles: [style.css]`. |
| `main.js` | 24x12 sprite poses, `composeCat`/`drawCat`, `shouldWalk`, `findStatusLine`, `placeCat`, `advanceWalker`, the weighted routine (`chooseRestAction`, `restDurationMs`, `poseFrameIndex`, `createRoutine`, `advanceRoutine`) and the overlay `activate`. |
| `style.css` | Fixed overlay box with `pointer-events: none` and pixelated canvas rendering. |
| `screenshots/` | Five PNG states and the 9 s demo GIF used above; never packed into the ZIP. |
