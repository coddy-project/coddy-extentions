# Chat comments

Comments on a selection in the conversation, like the comments of ChatGPT:
select text in a message, write a comment, and the comments go out with the
next prompt.

## What it does

- Selecting text in the transcript shows a small comment button at the end of
  the selection. It carries the number of the comment when the text is already
  commented, and a comment glyph for a new one. It opens an editor with the
  selected text and a comment field; Save keeps the comment, Delete removes it.
  The button disappears when the selection is dropped without using it; while
  the editor is open it stays at the selection.
- A comment remembers the nearest heading above the selection and sends it as
  its context.
- Every distinct selection is one chip above the composer, numbered in the
  order it appeared. Several comments on the same text share a chip with a
  `+N` badge. Clicking a chip scrolls to its text and opens the list, where each
  comment can be edited or deleted and another one added. The × of a chip arms
  a red Delete button next to it; only that button removes the comments.
- The commented selection is highlighted in the transcript and carries its
  number.
- The next prompt sent from the composer - by Enter or by the send button -
  carries the comments before the user's own text:

  ```
  <coddy-comment>
  1. Context: <the heading above the selection>
  Selected text:
  <the selection>
  User comment:
  <the comment>
  </coddy-comment>
  ```

- Comments are stored per session in `localStorage` and survive reloads. They
  are cleared once `/v1/responses` accepts the prompt with them; a refused
  send gives the operator's own draft back without the block and keeps the
  comments.
- **Extensions → Conversation comments** lists the comments of the open
  session, with locate, edit and delete.

## Install

Build the ZIP from this folder and install it through **Settings →
Extensions** in the web UI:

```sh
python -m zipfile -c chat-comments.zip manifest.json main.js style.css
```

Enable it and accept the risk for its digest. The extension reloads the page.

## Permissions

`ui.page` (the page in the Extensions menu) and `sessions.read` (the current
session id). It uses no backend.

## How it works

The extension draws in the app origin. A comment is anchored by a text quote -
the selected text, 48 characters of context on each side and the offset - and
not by DOM nodes, because the transcript re-renders and streams. The live
Range for the highlight and the number is rebuilt from the quote whenever the
transcript changes. The comment block never sits in the field while typing: on
Enter or a click on the send button the extension puts the `<coddy-comment>`
block plus the draft into the composer through `coddy.composer.setText`, waits
until React has committed it, and replays the send. The POST to
`/v1/responses` is observed: a taken prompt clears the comments, a refused one
puts the operator's own draft back without the block.

## Limits

- The chip row is injected into `.composer-card` and the send is intercepted
  through `#btn-send` / `#composer`: these are app DOM contracts, not extension
  API. A change to the composer markup needs this extension updated.
- Highlights use the CSS Custom Highlight API (Chromium-based engines). Without
  it comments, chips and sending still work, but the selection is not painted.
- A comment resolves only while its message is in the transcript window; an
  older message that is not in the DOM is resolved when it is rendered again.
- Enter is intercepted only for the composer textarea and not while a slash or
  mention menu is open; during a running turn the comments stay for the next
  prompt.

## Screenshots

The comment button next to the selected text:

![Comment button next to the selected text](screenshots/selection-button.png)

The comment editor with the selected text and the nearest heading as context:

![Comment editor with the selected text and its context](screenshots/comment-editor.png)

The comment chip above the composer and the operator's own refinement:

![Comment chip above the composer](screenshots/composer-chip.png)

The prompt sent to the model: the `coddy-comment` block before the user's text:

![coddy-comment block in the sent prompt](screenshots/sent-prompt.png)

## Tests

`npm test` at the repository root runs `chat-comments/main.test.ts` against the
real extension runtime (jsdom) with a fake composer: a comment survives a
reload and stays with its own chat, the comment button hides when the selection
is dropped and stays while the editor is open, and the comments go out with the
prompt on Send and on Enter without ever entering the field.
