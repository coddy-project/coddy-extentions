# Eye of Sauron

A lidless fiery eye that floats beside the chat and watches the session. On a wide screen it sits in the right margin (112px) and glides to the height of the line it watches; on a narrow one it keeps the top-right corner of the transcript (48px) and only its pupil moves. On a touch screen, where no pointer hovers, a tap on the text holds a pointer spot for 2.6s so the burst of readings still plays. In a light theme the Eye of Sauron is powerless: it sleeps the day away, closed, dim and still, and wakes again when a dark theme returns.

The Eye is pixel art: a 28x28 sprite drawn on a canvas with crisp, unsmoothed cells, animated every frame. The three flames flicker, the lids blink, the slit pupil narrows and widens, and the iris snaps across the socket cell by cell.

The session's state becomes the Eye's manners. It half-drowses and blinks while the chat is quiet, scans the line being read, follows the pointer over the transcript, turns to the composer while a draft is held, burns and locks on the writing tip while an answer streams, watches the newest row while a turn works, and burns red with a wide pupil when a permission or question prompt waits for the operator. Anything pending keeps it open: the lidless Eye never blinks while there is something to watch.

While a turn runs, the Eye casts a spotlight on the **last active** thought of the agent in the transcript: the newest visible **collapsed** thinking or tool row that sits **after the newest user prompt**. A thought left over from an earlier turn, above that prompt, is never the target - so a fresh prompt does not send the ray up to the previous message; until the new turn writes a thought of its own there is no spotlight at all. The todo list, plan cards, generation summaries, the live status line and any row the reader has expanded are never read. A new thought takes the light over as soon as it appears. One marching pixel ray runs from the Eye to a spot that sweeps the thought line slowly, from its start to its end and back (7s per round trip); a dithered patch of warm pixels follows the spot and, blended with `screen`, washes the letters under it while the pupil follows the light.

Outside the text the Eye is calm - dimmer, slow halo pulse, no quiver, narrow slit. Once the pointer is on the transcript text it turns excited, focused and fast: brighter, quivering by a pixel every 0.12s, flames one row taller and at 45% of their step, the halo pulsing every 110ms instead of 620 and the slit 0.7 cells wider. It focuses on the line under the pointer - the box rides that line and a spotlight comes on for it, darting along it in a fast 620ms round trip (`dartSweep`) whether or not a turn is running - and the pupil looks at the moving spot, sliding with the ray along the line toward the text (`dartLook`) instead of swinging across the socket. The darting lasts a burst of two round trips (1.24s, `dartPhase`); then it rests at the start of the line: the ray fades out over 260ms (`dartFade`) and disappears instead of staying lit, the quiver stops and the flames fall back to their calm step, while the halo keeps pulsing, slower, every 380ms and the pupil stays aimed at the line - so the Eye stays alive without wearing the reader out. Moving the pointer to another line starts a fresh burst. Over the composer, the header, the margin or on leaving, it settles back. Only the band of the transcript actually in sight counts: below the sticky header and above the composer bar, so scrolling never sends the Eye, its ray or the lit patch behind the header or the input.

The extension also replaces the platform arrow with a pixel cursor of its own: an arrow pointing up-left whose head is the burning iris with its slit pupil, a spark and a dithered halo, and whose tail is a dashed ray. Over links, buttons and other controls the pointer uses a brighter, wider-slit variant; text fields keep the I-beam. The cursor stylesheet is the extension's own `<style data-se-cursor>` element and goes away with it.

![Eye of Sauron demonstration](screenshots/sauron-eye-demo.gif)

*Moving the pointer down the lines, holding a draft in the composer, then sending a brief prompt: the eye rides the pointed line, turns down to the composer, and burns while the answer streams (1280px, dark theme).*

## Screenshots

The two cursors, drawn from `cursorPixels`: the calm Eye arrow for the default pointer and the excited, wider-slit one for controls.

![The Eye cursor arrow](screenshots/cursor-calm.png)

![The excited Eye cursor over controls](screenshots/cursor-hot.png)

The excited Eye with the pointer on the transcript text: brighter, slit wider, quivering, halo pulsing fast (1280px, dark).

![The excited Eye on the text](screenshots/excited-dark-1280.png)

The spotlight on the last active collapsed thought of a waiting turn: one pixel ray from the Eye onto the tool row above the permission card, the lit patch on its letters, and the same scene scrolled to the top of the transcript - both eye and ray stay inside the visible band.

![The spotlight on the last active agent notice](screenshots/spotlight-dark-1280.png)

![The spotlight later in its sweep](screenshots/spotlight-right-dark-1280.png)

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

In a light theme the Eye of Sauron is powerless: it sleeps - closed lids, dim and desaturated canvas, no flames, no pulse, no blink, no gaze and no ray - until a dark theme wakes it. Moving the pointer over the text does nothing while it sleeps.

![The eye in the light theme](screenshots/eye-light-1280.png)

At 390px the eye (48px) keeps the top-right corner of the transcript and looks down at the reading line. On a touch screen a tap on the text starts the burst of fast readings: the ray darts along the tapped line for 1.24s, fades out over 260ms and is gone, while the eye stays aimed at the line and pulses; it lets go of the spot 2.6s after the tap.

![The eye at 390px](screenshots/eye-dark-390.png)

While a host drawer, dialog, sheet or menu is open over the chat (Settings, History, the scheduler, docs, confirmations, pickers, context menus), the Eye steps out of sight instead of drawing over it, and comes back when the panel closes. The extension overlay layer sits above the host's own panels, so the Eye hides rather than compete with them.

![Settings open: no eye and no ray over the panel](screenshots/settings-open-dark-1280.png)

## Install

From this folder, archive the three files at the ZIP root:

```bash
python -m zipfile -c sauron-eye.zip manifest.json main.js style.css
```

In the running web UI, open **Settings → Extensions**, install the ZIP, inspect its digest and accept the risk to enable it. To update, remove the installed package, rebuild the ZIP, install it and approve the new digest.

## How it works

- The eye opens through `coddy.ui.openOverlay`, so the host draws no scrim, no focus trap and no title bar over it. Its own box is `position: fixed`, `pointer-events: none` and `aria-hidden`, and it is the only extension element on the screen.
- The sprite is one `<canvas>` of 28x28 cells. `pixelEye({state, gazeX, gazeY, pupilRx, blink, timeMs, focus})` is a pure frame builder: it fills a grid of 17 palette indices (`EYE_PALETTE`: socket void, lid shades, four iris bands, a bright iris glow, the dark slit pupil, spark and four `rgba` halo shades) and never touches the DOM. The almond socket is `HALF_H * (1 - dx^2)` tall per column, the iris is a disc clipped by the socket, the pupil a slit ellipse whose half-width is `pupilRadiusFor(state, focus)`, and the rest of the socket is void or a dithered halo. Flames are drawn over the lids, one flicker step per state (`FLAMES`: 170ms idle to 60ms demand); with `focus` they step at 45% of that and grow one row taller, and the halo breathes between its state shade and the next brighter one every 110ms instead of every 620ms. Canvas backing size is a whole number of CSS-free device pixels per cell (`Math.round(size * devicePixelRatio / 28)`), so the cells stay square at any density; `image-rendering: pixelated` keeps the canvas crisp if the layout scales it.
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
- The eye re-measures at most every 120ms and only when something marked it dirty: a scroll anywhere in the document (capture listener), `pointermove`, a window resize, `coddy.chat.onStatusChange`, `coddy.composer.onDraftChange`, the `tabChanged`, `turnEnded` and `surfaceChanged` events, or a DOM mutation observed on `document.body`. While the document scrolled within the last 220ms the gap drops to 48ms and the smoothing half-lives from 110/150ms to 60ms (`BRISK_HALF_LIFE_MS`), so fast scrolling does not leave the box trailing its line. `pointerOverText` decides excitement: the pointer inside the visible band and within `.messages-inner`; the Eye's `data-focus` then reads `"burst"` while it darts, `"settled"` once the burst is over and `"false"` outside the text. CSS dims the calm canvas, quivers only the burst one and gives the settled one a slight lift. Every rendered line is first passed through `clampLineToColumn`: a line the host clips with ellipsis or its own horizontal scroll (a long command row, a wide code row) still reports its full text rect far past the column, even past the Eye at the right margin, and clipping it to the column and the visible band keeps the ray aimed at the text the reader can see - no ray ever flies out to the other side. With the pointer on a text line (`watchedLine(rows, pointer.y)`) the box rides that clamped line, a new line under the pointer restarts the burst clock (`dartKey`), the ray aims at it and `dartPhase(now - burstStartAt)` gives the burst of two fast 620ms sweeps (`dartSweep`) and then `settled: true` resting at the line's start. `dartFade(now - burstStartAt)` is the ray's `globalAlpha`: 1 through the burst, then falling to 0 over 260ms so the ray disappears instead of staying lit; past that the ray canvas is cleared and nothing is drawn, while the aim stays at the line and the pupil keeps watching it. The pupil takes `gazeOffset` toward the spot adjusted by `dartLook` during the burst (it slides most of two cells with the ray, staying on the text's side) and plain `gazeOffset` once settled, with the easing back to the normal one. `pixelEye({..., focus, settled})` keeps the halo pulsing every 380ms when settled (`SETTLED_PULSE_MS`) with the calm flame step. Padding or an empty column keeps the resting gaze. The animation loop runs on `requestAnimationFrame` and eases the gaze and the pupil every frame; `blinkAmount` closes the lids for 190ms every 4.2 to 9 seconds, and only in `idle`. In a light theme - `themeDormant(coddy.theme.get())`, re-read on `coddy.theme.onChange` - the Eye is dormant: `data-dormant="true"` dims and desaturates it in CSS and stops the bob, `pixelEye({..., asleep: true})` draws one frozen closed-lid frame with no flames, no halo pulse and zero gaze, the state falls back to `idle` so no spot, ray or focus starts, and a dark theme wakes it again.
- `cursorPixels(excited)` builds the cursor sprite in the same pure style (20x22 cells, tip at the 1,1 hotspot): a wedge head shaded through the iris ramp with a slit pupil, spark and dithered halo, and a three-cell dashed ray as its tail. `installCursor` paints the calm and excited sprites onto small canvases, turns them into PNG data URLs and injects one `<style data-se-cursor>` rule set: `html, body` take the calm arrow with `auto`, and `a`, `button`, `summary`, `label`, `select` and ARIA button/link/tab/menuitem roles take the excited one with a `pointer` fallback, so text fields keep their I-beam. The style element is removed when the extension stops, and a document without a 2D canvas (the jsdom test host) simply gets no cursor.
- The spotlight is drawn on a second canvas the size of the window (`fitRays`), one z-layer below the eye and `mix-blend-mode: screen`, so its lit patch brightens the text under it. While a turn runs, `activityRayRows(rows, viewport, 1)` picks the single newest visible thought row the Eye may read: a `[data-row-id]` after the newest user prompt (`u_` / `wake_`, `turnActivityFlags`) that is a `.thinking-row` (`th_`, `tc_`, `cmp_`, `goal_`) whose `details` element is collapsed. Rows before that boundary, plan cards (`pd_`), generation summaries (`generation_`), the todo checklist, the live status line and expanded rows are never targets. A row whose id changes starts the sweep again. A running turn is `coddy.chat.status().turnActive`, a non-idle `activity`, any visible tool row whose `data-status` is `pending`, `in_progress` or `running` (`isLiveToolStatus`), or the live generation line. `spotlightSweep` maps time onto a 7s triangle wave (3.5s from the start of the line to its end and 3.5s back) and `spotlightPoint` lands it on the row's text with a 12px inset. `rayCells` draws one Bresenham staircase of 4px cells from the centre of the Eye to the spot, lit in runs of four cells with two-cell gaps shifted by `phase = floor(time / 110ms) % 6` so the dashes travel away from the Eye and never back into it; colour grades from pale yellow at the Eye to orange at the spot. The pupil follows the moving spot (except in `searching`, which keeps its own side-to-side sweep).
- `hostOverlayOpen(doc)` holds the selectors of host surfaces that open over the chat: `[data-testid="settings-screen"]`, `[data-testid="sessions"]`, `[data-testid="scheduler-drawer"]`, the `.settings-dock-cluster`, `.scheduler-dock-cluster` and `.docs-dock-cluster` panels, `[role="dialog"]`, `[aria-modal="true"]`, `[role="menu"]`, `dialog[open]` and the `.mode-menu-backdrop`, `.slash-sheet-backdrop`, `.confirm-dialog-backdrop` and `.docs-lightbox` sheets, skipping anything hidden by attribute, inline style or a hidden ancestor. While one is open the Eye and its ray are hidden at the top of `measure` (the mutation that opens or closes the panel marks the overlay dirty, so the next measurement updates it).
- The eye is hidden while there is no transcript in the DOM, and a `driftOffset` wander keeps the pupil alive when the transcript has no text lines in view.

## Compatibility and permissions

API 1 UI extension (`1.0.0`). It declares the `ui.pages` feature and the `ui.page` permission, starts no backend and sends no request of its own: everything it reads is the rendered DOM, `coddy.chat.status()` and `coddy.composer.getText()`. Verified against Coddy 1.5.6 on a stock `coddy serve` with a seeded session and a local mock OpenAI-compatible provider, at 1280x900 (dark and light) and 390x844 (dark). The selectors it relies on are `.chat-scroll`, `#messages.chat-scroll`, `.messages-inner`, `[data-row-id]`, `[data-testid="composer-panel"]`, `[data-testid="permission-prompt-card"]` and `.question-prompt-card`.

## Known limitations

- `searching` was not seen on screen: it needs a running turn while the transcript is scrolled away from the newest line, and the QA runs did not scroll during a stream. The state and its sweep are unit-tested.
- A question prompt was not exercised live (the mock provider produced a permission prompt only); `demand` was seen on the permission card. When a prompt card is not found in the DOM, `demand` falls back to looking at the newest row.
- The eye only knows lines the browser has rendered. Rows outside the transcript window are invisible to it, and a line split inside a tool card or a code block counts as one line per rendered text run.
- On screens narrower than the chat column plus the eye (about 700px), the eye sits inside the column, in the top-right corner of the visible band, and can cover part of the first visible row (at 48px it is smaller, but the corner is still shared with the text). On a touch screen the burst starts from a tap and lets go after 2.6s, since there is no pointer that hovers.
- Measuring a row walks its text nodes and calls `getClientRects()` on each, so a very long answer costs a layout pass every 120ms while it is the watched row.
- The eye drifts and blinks with CSS animations and JavaScript easing; reduced-motion only turns the CSS animations off.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Package identity, permission and compatibility declarations. |
| `main.js` | The extension: the pure pixel frame builder `pixelEye` with its palette, the spotlight helpers (`isActivityRowId`, `isLiveToolStatus`, `activityRayRows`, `spotlightSweep`, `spotlightPoint`, `rayCells`, `dartSweep`, `dartLook`), the cursor builder `cursorPixels`, line, state, gaze and placement helpers exported for `test/examples.test.ts`, the overlay mount, the measurement loop and the two canvas painters. |
| `style.css` | The eye box and the window-sized ray sheet: pixelated canvases, per-`data-state` drop-shadow glow, hover bob and the reduced-motion override. |
| `screenshots/` | The demo GIF and the captures the README embeds; never part of the ZIP. |
