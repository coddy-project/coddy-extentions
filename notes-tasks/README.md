# Notes & Tasks

Open a local folder from Coddy and edit its Markdown and text files. The panel follows the Coddy theme and language. Hover over an icon for its name. On narrow screens, use the sidebar icon (**Files**) to switch between the folder and the editor.

## Install

To build from source, run these commands at the repository root with Node.js 22, Bash and Python 3.

```sh
npm ci --ignore-scripts
npm run build:notes
```

Install `build/extensions/notes-tasks.zip`, not a ZIP of the source directory. The build bundles Marked and DOMPurify into the entry module, so reading a note needs no CDN.

Open Coddy over HTTPS or localhost in a desktop browser with `showDirectoryPicker` support, such as Chrome or Edge. Install the ZIP in **Settings → Extensions**, review it and enable it. Open **Extensions → Notes & Tasks**, click the folder icon (**Choose folder**) and grant read/write access. Try an empty test folder first.

The folder lives on the computer running the browser, even when Coddy runs on a remote server. The extension uses the browser's File System Access API. It does not send notes to the server or a model. As with other web extensions, only enable code you trust in the same origin.

## Write a note or plan

- The page with a plus (**New note**) creates a Markdown file in the current folder. Enter a name and press Enter. Include `.txt` for a plain text file. If the file exists, choose another name.
- The calendar (**Today**) opens `YYYY-MM-DD.md` in the current folder, using the browser's local date. The first click creates the file with a date heading and a task section. Later clicks open the existing file.
- **Tasks** lists Markdown checkboxes in the open file. Type a task and press Enter to append `- [ ]` and its label. Check a box to change it to `[x]`. The panel skips fenced code examples.
- The disk icon (**Save**) or **Ctrl/Cmd+S** writes the file. Switching files or folders also saves pending edits. Closing the panel keeps the draft in the tab. Save before reloading the page or closing the tab. Choose the folder again after a reload.

Click the folder name to change folders. Use the refresh button in the search field to list changes on disk. The one next to the file name reloads the file. If another editor changed the file since you opened it, saving stops. Copy the draft before reloading, then merge your edits. Avoid simultaneous writes from multiple editors.

The file list shows subfolders and `.md` and `.txt` files, skipping names that start with a dot. Search filters the current folder. Open UTF-8 files up to 2 MiB. Saving preserves a UTF-8 BOM and uses CRLF if the original file contained CRLF, otherwise LF.

## Read Markdown

Click the book beside the file name to preview the current draft. The pencil returns to the editor. **Ctrl+E** (**Cmd+E** on macOS) switches views when the browser passes the shortcut to the page. Switching views does not save the file. On narrow screens the task list folds down to a progress indicator while reading. Click the chevron to expand it. Plain `.txt` files stay in the editor.

The preview formats headings, lists, tables, links, quotes and code. Check off tasks in the **Tasks** pane to update the draft and preview together. Embedded HTML stays literal. Images show their alternative text without fetching the image. Only HTTP and HTTPS links open in a new tab.

## Screenshots

![Daily plan in the Coddy System theme](screenshots/coddy-system.png)

[Source editor](screenshots/edit.png) · [Light theme](screenshots/light.png) · [Narrow layout in Rosé Pine](screenshots/narrow-390.png)
