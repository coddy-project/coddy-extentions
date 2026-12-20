# Eye of Sauron

A lidless fiery eye that floats beside the chat and watches the session. On a wide screen it sits in the right margin and glides to the height of the line it watches; on a narrow one it keeps the top-right corner of the transcript and only its pupil moves.

The Eye is pixel art: a 28x28 sprite drawn on a canvas with crisp, unsmoothed cells, animated every frame. The three flames flicker, the lids blink, the slit pupil narrows and widens, and the iris snaps across the socket cell by cell.

The session's state becomes the Eye's manners. It half-drowses and blinks while the chat is quiet, scans the line being read, follows the pointer over the transcript, turns to the composer while a draft is held, burns and locks on the writing tip while an answer streams, watches the newest row while a turn works, and burns red with a wide pupil when a permission or question prompt waits for the operator. Anything pending keeps it open: the lidless Eye never blinks while there is something to watch.

While a turn runs, the Eye also throws pixel gaze rays at the rows the agent is busy in inside the transcript: its reasoning rows (`th_`), tool calls (`tc_`) and plan snapshots (`pd_`). Up to three visible busy rows get a marching staircase of 4px orange cells from the Eye to the row's text start, and the Eye's pupil looks at the newest of them.

![Eye of Sauron demonstration](screenshots/sauron-eye-demo.gif)

*Moving the pointer down the lines, holding a draft in the composer, then sending a brief prompt: the eye rides the pointed line, turns down to the composer, and burns while the answer streams (1280px, dark theme).*

## Screenshots

Gaze rays over a running turn: three busy rows of the agent in view, each with its own dashed staircase from the Eye, and a permission prompt waiting below.

![Gaze rays at the agent's busy rows](screenshots/rays-dark-1280.png)

The resting eye beside the reading line of the transcript, in the right margin of the chat column at 1280px.

![The eye beside the reading line](screenshots/eye-dark-1280.png)

The pointer on a line of the transcript: the eye moved level with it and its pupil points at the pointer.

![The eye following the pointer line](screenshots/pointer-dark-1280.png)

A draft held in the composer: the eye dropped to the foot of the transcript and looks at the field, its slit a little wider.

![The eye turned to the composer draft](screenshots/draft-dark-1280.png)

An answer streaming: the eye burns hotter and its pupil locks on the end of the growing line.

![The eye burning while an answer streams](screenshots/writing-dark-1280.png)

A permission prompt waiting for the operator: the eye moved beside the card, its pupil is wide and the glow is red.

![The eye locked on a pending permission prompt](screenshots/demand-dark-1280.png)

The same layout in the light theme, where the dark socket keeps the eye legible.

![The eye in the light theme](screenshots/eye-light-1280.png)

At 390px the eye keeps the top-right corner of the transcript and looks down at the reading line.

![The eye at 390px](screenshots/eye-dark-390.png)

## Install

From this folder, archive the three files at the ZIP root:

```bash
python -m zipfile -c sauron-eye.zip manifest.json main.js style.css
```

In the running web UI, open **Settings → Extensions**, install the ZIP, inspect its digest and accept the risk to enable it. To update, remove the installed package, rebuild the ZIP, install it and approve the new digest.

## How it works

- The eye opens through `coddy.ui.openOverlay`, so the host draws no scrim, no focus trap and no title bar over it. Its own box is `position: fixed`, `pointer-events: none` and `aria-hidden`, and it is the only extension element on the screen.
- The sprite is one `<canvas>` of 28x28 cells. `pixelEye({state, gazeX, gazeY, pupilRx, blink, timeMs})` is a pure frame builder: it fills a grid of 17 palette indices (`EYE_PALETTE`: socket void, lid shades, four iris bands, a bright iris glow, the dark slit pupil, spark and four `rgba` halo shades) and never touches the DOM. The almond socket is `HALF_H * (1 - dx^2)` tall per column, the iris is a disc clipped by the socket, the pupil a slit ellipse whose half-width is `pupilRadiusFor(state)`, and the rest of the socket is void or a dithered halo. Flames are drawn over the lids, one flicker step per state (`FLAMES`: 170ms idle to 60ms demand). Canvas backing size is a whole number of CSS-free device pixels per cell (`Math.round(size * devicePixelRatio / 28)`), so the cells stay square at any density; `image-rendering: pixelated` keeps the canvas crisp if the layout scales it.
- Each measurement reads the transcript viewport (`#messages.chat-scroll`, falling back to `.chat-scroll`) and `.messages-inner`, then picks the rows of `[data-row-id]` that intersect that viewport. For the nearest row it collects the client rects of every visible text node with `Range.getClientRects()` and folds rects that share a vertical centre into one rect per rendered line (`linesFromRects`).
- The watched line is the line nearest the anchor (`watchedLineIndex`). The anchor is the pointer while the pointer is inside the transcript in the resting state, otherwise `anchorYFor`: 26px above the bottom of the viewport while a turn runs, and 42% down the viewport while it does not.
- `eyeStateFor` turns the session into one of six states from `coddy.chat.status()` (`turnActive`, `activity`, `permissionPending`, `questionPending`), the scroll position (`isAtBottom`: the scrolled gap of the transcript or of the document on the stacked shell) and the composer draft (`coddy.composer.getText()`):

| State | Session signal | Eye behavior |
| --- | --- | --- |
| `idle` | no turn, no pending prompt, empty draft | scans along the watched line (`scanFraction`), the only state that blinks |
| `summoned` | quiet chat with a non-empty draft | drops to the foot of the transcript and looks into the composer field (`[data-testid="composer-panel"]`) |
| `working` | a turn runs and is not writing | steady glow, looks at the newest row's line, lidless |
| `writing` | `turnActive` with `activity === "writing"` | burning glow, pupil locked on the writing tip of the newest line, lidless |
| `searching` | a turn runs, but the transcript is scrolled away from the newest line | the eye sweeps side to side (`searchOffset`), dimmer, lidless |
| `demand` | `permissionPending` or `questionPending`, or activity `permission`/`question` | red glow, widest pupil (`pupilRadiusFor`), locks on the prompt card (`[data-testid="permission-prompt-card"]`, `.question-prompt-card`) or the newest row when the card is not drawn, lidless |

- `gazeOffset` turns the vector from the eye centre to the target into an iris offset clamped to an ellipse of 16 by 10 units, saturating with distance. `approach` smooths the gaze, the eye box and the pupil width, so a jump between lines glides instead of snapping. `eyePlacement` decides between the right margin and the column's top-right corner, and clamps the box inside the transcript.
- The eye re-measures at most every 120ms and only when something marked it dirty: a scroll anywhere in the document (capture listener), `pointermove`, a window resize, `coddy.chat.onStatusChange`, `coddy.composer.onDraftChange`, the `tabChanged`, `turnEnded` and `surfaceChanged` events, or a DOM mutation observed on `document.body`. The animation loop runs on `requestAnimationFrame` and eases the gaze and the pupil every frame; `blinkAmount` closes the lids for 190ms every 4.2 to 9 seconds, and only in `idle`.
- Gaze rays are drawn on a second canvas the size of the window (`fitRays`), one z-layer below the eye. While `turnActive` is true, `activityRayRows` picks up to three visible `[data-row-id]` rows whose id starts with `th_`, `tc_` or `pd_`, newest first; `rowRayPoint` lands each ray at the row's text start, mid-height. `rayCells` walks one Bresenham staircase of 4px cells from the eye centre to that point and lights runs of three cells with three-cell gaps, shifted by `phase = floor(time / 70ms) % 6` so the dashes march toward the row; colour grades from pale yellow near the Eye to orange at the row. In `working` the gaze target is the newest ray's landing point; in the other turn states the pupil keeps its own target while the rays still mark the busy rows.
- The eye is hidden while there is no transcript in the DOM, and a `driftOffset` wander keeps the pupil alive when the transcript has no text lines in view.

## Compatibility and permissions

API 1 UI extension (`0.1.0`). It declares the `ui.pages` feature and the `ui.page` permission, starts no backend and sends no request of its own: everything it reads is the rendered DOM, `coddy.chat.status()` and `coddy.composer.getText()`. Verified against Coddy 1.5.6 on a stock `coddy serve` with a seeded session and a local mock OpenAI-compatible provider, at 1280x900 (dark and light) and 390x844 (dark). The selectors it relies on are `.chat-scroll`, `#messages.chat-scroll`, `.messages-inner`, `[data-row-id]`, `[data-testid="composer-panel"]`, `[data-testid="permission-prompt-card"]` and `.question-prompt-card`.

## Known limitations

- `searching` was not seen on screen: it needs a running turn while the transcript is scrolled away from the newest line, and the QA runs did not scroll during a stream. The state and its sweep are unit-tested.
- A question prompt was not exercised live (the mock provider produced a permission prompt only); `demand` was seen on the permission card. When a prompt card is not found in the DOM, `demand` falls back to looking at the newest row.
- The eye only knows lines the browser has rendered. Rows outside the transcript window are invisible to it, and a line split inside a tool card or a code block counts as one line per rendered text run.
- On screens narrower than the chat column plus the eye (about 700px), the eye overlaps the top-right corner of the transcript instead of sitting beside it, and can cover part of the first visible row.
- Measuring a row walks its text nodes and calls `getClientRects()` on each, so a very long answer costs a layout pass every 120ms while it is the watched row.
- The eye drifts and blinks with CSS animations and JavaScript easing; reduced-motion only turns the CSS animations off.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Package identity, permission and compatibility declarations. |
| `main.js` | The extension: the pure pixel frame builder `pixelEye` with its palette, the ray helpers (`isActivityRowId`, `activityRayRows`, `rowRayPoint`, `rayCells`), line, state, gaze and placement helpers exported for `test/examples.test.ts`, the overlay mount, the measurement loop and the two canvas painters. |
| `style.css` | The eye box and the window-sized ray sheet: pixelated canvases, per-`data-state` drop-shadow glow, hover bob and the reduced-motion override. |
| `screenshots/` | The demo GIF and the captures the README embeds; never part of the ZIP. |
