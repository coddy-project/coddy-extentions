# Eye of Sauron

A lidless fiery eye that floats beside the chat and follows the transcript. On a wide screen it sits in the right margin and glides to the height of the line it watches; on a narrow one it keeps the top-right corner of the transcript and only its pupil moves. The pupil and the iris shift towards the end of the line the chat is reading, towards the writing tip while an answer streams, and towards whatever line the pointer rests on.

The eye is a decorative overlay: it takes no clicks, is hidden on screens without a transcript, burns brighter while the chat writes, blinks every few seconds and falls back to a slow drift when no line is on screen.

![Eye of Sauron demonstration](screenshots/sauron-eye-demo.gif)

*Moving the pointer down the transcript, then scrolling it: the eye glides along the margin with the line it follows and its pupil tracks the text (1280px, dark theme).*

## Screenshots

The eye beside the reading line of the transcript, in the right margin of the chat column at 1280px.

![The eye beside the reading line](screenshots/eye-dark-1280.png)

The pointer on a line of the transcript: the eye moved to that line and its pupil points at the pointer.

![The eye following the pointer line](screenshots/pointer-dark-1280.png)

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
- Each measurement reads the transcript viewport (`#messages.chat-scroll`, falling back to `.chat-scroll`) and `.messages-inner`, then picks the rows of `[data-row-id]` that intersect that viewport. For the nearest row it collects the client rects of every visible text node with `Range.getClientRects()` and folds rects that share a vertical centre into one rect per rendered line (`linesFromRects`).
- The watched line is the line nearest the anchor (`watchedLineIndex`). The anchor is the pointer while the pointer is inside the transcript, otherwise `anchorYFor`: 26px above the bottom of the viewport while `coddy.chat.status()` reports `turnActive` with `activity === "writing"`, and 42% down the viewport while it does not.
- `gazeOffset` turns the vector from the eye centre to the line's text end (`lineTarget`) into an iris offset clamped to an ellipse of 16 by 10 units, saturating with distance. `approach` smooths both the gaze and the eye box, so a jump between lines glides instead of snapping. `eyePlacement` decides between the right margin and the column's top-right corner, and clamps the box inside the transcript.
- The eye re-measures at most every 120ms and only when something marked it dirty: a scroll anywhere in the document (capture listener), `pointermove`, a window resize, `coddy.chat.onStatusChange`, the `tabChanged`, `turnEnded` and `surfaceChanged` events, or a DOM mutation observed on `document.body`. The animation loop runs on `requestAnimationFrame` and eases the gaze every frame; `blinkAmount` closes the lids for 190ms every 4.2 to 9 seconds.
- The eye is hidden while there is no transcript in the DOM, and a `driftOffset` wander keeps the pupil alive when the transcript has no text lines in view.

## Compatibility and permissions

API 1 UI extension (`0.1.0`). It declares the `ui.pages` feature and the `ui.page` permission, starts no backend and sends no request of its own: everything it reads is the rendered DOM and `coddy.chat.status()`. Verified against Coddy 1.5.6 on a stock `coddy serve` with a seeded session at 1280x900 (dark and light) and 390x844 (dark). The selectors it relies on are `.chat-scroll`, `#messages.chat-scroll`, `.messages-inner` and `[data-row-id]`.

## Known limitations

- The burning state (`coddy.chat.status()` reporting `activity === "writing"`) was not exercised on a live turn: the test server had no provider configured. The class toggle and the CSS it drives are in the code, but the state has not been seen on screen.
- The eye only knows lines the browser has rendered. Rows outside the transcript window are invisible to it, and a line split inside a tool card or a code block counts as one line per rendered text run.
- On screens narrower than the chat column plus the eye (about 700px), the eye overlaps the top-right corner of the transcript instead of sitting beside it, and can cover part of the first visible row.
- Measuring a row walks its text nodes and calls `getClientRects()` on each, so a very long answer costs a layout pass every 120ms while it is the watched row.
- The eye drifts and blinks with CSS animations and JavaScript easing; reduced-motion only turns the CSS animations off.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Package identity, permission and compatibility declarations. |
| `main.js` | The extension: pure line, gaze and placement helpers exported for `test/examples.test.ts`, the overlay mount, measurement loop and animation. |
| `style.css` | The eye box: halo pulse, flame flicker, hover bob, the burning state and the reduced-motion override. |
| `screenshots/` | The demo GIF and the captures the README embeds; never part of the ZIP. |
