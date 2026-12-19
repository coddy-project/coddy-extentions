# Turn navigator

Combines a chat's turn outline with a proportional turn rail beside the transcript. The **Turns** button in the chat header opens a popover (a bottom sheet on narrow screens) with the numbered prompts, a filter once the chat has more than eight turns, and marks for a plan snapshot, a goal turn or a pending question/permission request. The compact rail panel at the top right of the transcript shows every turn as a tick at its place in the history, with a `5 / 16` position chip at its top and the current turn's tick in the accent colour. Its track grows with the turn count (96px to 360px) instead of spanning the full window, so a short chat stays compact and a long chat stays within a capped panel. Both surfaces drive the same jump; `Alt+Up` and `Alt+Down` step between turns without opening either.

Jumps use the host's own earlier-messages control to bring a row into the DOM when it is not rendered yet, then scroll the prompt to 12px below the chat header, flash its row, move focus to it and announce the turn in a polite live region. Turns whose prompt cannot reach the top because the transcript is already at its end still become the current turn, flash and announce.

![Turn navigator demonstration](screenshots/turn-navigator-demo.gif)

*Filtering the outline, jumping to a turn, hovering and clicking a rail tick, then stepping with Alt+Up and Alt+Down (1280px, dark theme).*

## Screenshots

The outline open over the transcript after jumping to turn 5, with the plan mark on its row and the rail's current tick and position chip matching the selection.

![The outline popover open over the transcript](screenshots/outline-dark-1280.png)

Hovering turn 12 on the rail shows its preview and time; the current turn's chip and tick stay visible beside it.

![The rail tooltip on turn 12](screenshots/rail-tooltip-dark-1280.png)

The same outline and rail in the light theme.

![The outline in the light theme](screenshots/outline-light-1280.png)

On a 390px screen the outline opens as a bottom sheet with 44px rows and a scrim over the transcript.

![The outline as a bottom sheet at 390px](screenshots/outline-sheet-dark-390.png)

The rail beside the narrow transcript; the column shifts left so ticks never cover the text.

![The rail at 390px](screenshots/rail-dark-390.png)

## Install

From this folder, archive the three files at the ZIP root:

```bash
python -m zipfile -c turn-navigator.zip manifest.json main.js style.css
```

In the running web UI, open **Settings → Extensions**, install the ZIP, inspect its digest and accept the risk to enable it. To update, remove the installed package, rebuild the ZIP, install it and approve the new digest.

## How it works

- The outline reads the current session's history through the host's `GET /coddy/sessions/{id}/messages` route, up to five pages of 1000 messages. It scans the pages like the host's transcript does: compaction summaries are skipped, a background wake opens and counts for a turn but has no row, a `goal_turn` row is shown as a goal turn, and `plan_document` snapshots mark their turn. The header button is mounted through the `chat.header` anchor; the outline, rail, tooltip and live region are appended to the document body. No backend runs and no request leaves the page's origin.
- A jump first checks whether the prompt row (`u_<turn>` or `goal_<turn>`) is in the DOM. When it is above the rendered window, the extension repeatedly activates the host's `.transcript-earlier-button` until the row appears, then scrolls `#messages.chat-scroll` (or the document on the stacked shell) so the row top is 12px below `.chat-title-column`. The row receives `tabindex="-1"` and focus, a `tn-flash` class for 1.2s, and a message in the `#tn-live` live region.
- The current turn is read from the rendered `[data-row-id]` rows at the reading line below the header; `u_`, `goal_`, `wake_`, `as_` and `th_` ids carry the turn number, and a jump pins its target until the reader scrolls or presses a navigation key.
- The rail is a compact glass panel anchored at the top right of the transcript below the header. Its track height follows the turn count (64px plus 16px per turn, clamped to 96px..360px) and shrinks to the room left above the composer, so a chat with one or two turns gets a 96px track, eight turns get 192px, sixteen get 320px, and the rail never stretches down the browser. A turn's tick fraction is its absolute `messageIndex` divided by the total message count; hit cells are the spaces between neighbouring ticks so close turns never cover each other. When a chat has hundreds of turns, one tick per turn would collapse into a solid strip: the rail folds contiguous turns into at most one tick per 9px of track (40 at its 360px cap), shows the covered range in the tooltip (`Turns 121–140 of 500`), and a click opens the first turn of that range; the outline still lists every turn individually for exact search and selection. On narrow screens where the transcript column reaches the right edge, the `tn-overlap` class adds 42px of right padding to `.messages-inner` and the rail clears the text.
- Marks are `plan` (a `plan_document` snapshot in the turn), `goal` (a goal turn) and `question` / `permission` (a pending prompt on the last turn, read from `coddy.chat.status()`). Each mark has a glyph, a text label and a tooltip; none is conveyed by colour alone.
- Keyboard: `Alt+Up` goes to the start of the current turn, or the previous turn when its prompt is already at the reading line; `Alt+Down` goes to the next turn, or to the end of the transcript from the last turn. Both are ignored in editable fields, during IME composition and while a host `dialog` is open. In the outline, `ArrowUp`/`ArrowDown` move the active row, `Home`/`End` jump to either end, `Enter` opens the active row, and `Escape` first clears the filter and then closes the dialog. `Tab`/`Shift+Tab` move focus through the close button, the filter, the list and the retry button without changing the selection. The rail itself is a pointer-only shortcut marked `aria-hidden`; the outline and the keyboard shortcuts are its accessible equivalent.
- The extension follows `tabChanged`, `turnEnded`, `hashchange` and a light geometry tick: switching sessions rebuilds the outline and rail, a finished turn refreshes the history from the server, and scrolling updates the position chip and current tick. The rail forwards wheel events to the transcript.

## Compatibility and permissions

API 1 UI extension. It declares the `ui.pages` feature and the `sessions.read` permission; it reads session history from the same authenticated routes the web UI speaks and starts no backend or external request of its own. The panel header button uses the public `chat.header` anchor; the rail, popover and jump rely on the chat screen's DOM (`.chat-scroll`, `.messages-inner`, `[data-row-id]`, `.chat-title-column`, `.chat-bottom`, `[data-testid="transcript-earlier"]`), verified against Coddy 1.4.111.

## Known limitations

- The outline covers at most the newest 5,000 messages (five pages of 1000); a longer history shows a "Showing the most recent turns only" note and the rail covers the turns that were read.
- A jump to a turn outside the rendered DOM clicks the host's "Show earlier messages" control once per chunk, so a very long session can take a moment and the view briefly passes through the rows it loads.
- A turn whose prompt cannot reach the reading line because the transcript has reached its end stays where the scroll clamps; it is still selected, flashed and announced, and the next scroll recomputes the current turn as usual.
- The rail positions use message-index fractions, not measured pixel heights: a turn with unusually many tool rows sits slightly differently in the rail than in the transcript. The compact track caps at 360px; above 40 turns the rail groups contiguous turns into range ticks at 9px intervals, and a click on a grouped tick opens the first turn of its range, while the outline lists every turn for exact selection.
- Scroll-to-rail geometry assumes the stock chat layout. A future host change to the chat screen classes above would need matching selectors here.
- The extension does not modify the host transcript or add a transcript anchor; the rail is its own fixed element. When the transcript column reaches the screen edge the extension adds right padding to `.messages-inner` through the `tn-overlap` class, which is the one host-layout rule it sets.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Package identity, permissions and compatibility declarations. |
| `main.js` | The extension: pure outline/rail helpers exported for `test/examples.test.ts`, history reading, outline popover, rail, jump and keyboard handling. |
| `style.css` | Header button, popover/bottom sheet, list rows and marks, rail ticks and tooltip, and the jump flash, all from host theme tokens. |
