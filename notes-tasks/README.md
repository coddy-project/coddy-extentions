# Notes & Tasks

Open a local folder from Coddy and edit its Markdown and text files. The panel follows the Coddy theme and language. Hover over an icon for its name. On narrow screens, use the sidebar icon (**Files**) to switch between the folder and the editor.

## Install

From this directory, build the ZIP with Python 3.

```sh
python -m zipfile -c ../notes-tasks.zip manifest.json main.js style.css
```

Open Coddy over HTTPS or localhost in a desktop browser with `showDirectoryPicker` support, such as Chrome or Edge. Install the ZIP in **Settings → Extensions**, review it and enable it. Open **Extensions → Notes & Tasks**, click the folder icon (**Choose folder**) and grant read/write access. Try an empty test folder first.

The folder lives on the computer running the browser, even when Coddy runs on a remote server. The extension uses the browser's File System Access API. It does not send notes to the server or a model. As with other web extensions, only enable code you trust in the same origin.

## Write a note or plan

- The page with a plus (**New note**) creates a Markdown file in the current folder. Enter a name and press Enter. Include `.txt` for a plain text file. If the file exists, choose another name.
- The calendar (**Today**) opens `YYYY-MM-DD.md` in the current folder, using the browser's local date. The first click creates the file with a date heading and a task section. Later clicks open the existing file.
- **Tasks** lists Markdown checkboxes in the open file. Type a task and press Enter to append `- [ ]` and its label. Check a box to change it to `[x]`. The panel skips fenced code examples.
- The disk icon (**Save**) or **Ctrl/Cmd+S** writes the file. Switching files or folders also saves pending edits. Closing the panel keeps the draft in the tab. Save before reloading the page or closing the tab. Choose the folder again after a reload.

Use the refresh button next to the folder name to list changes on disk. The one next to the file name reloads the file. If another editor changed the file since you opened it, saving stops. Copy the draft before reloading, then merge your edits. Avoid simultaneous writes from multiple editors.

The file list shows subfolders and `.md` and `.txt` files, skipping names that start with a dot. Search filters the current folder. Open UTF-8 files up to 2 MiB. Saving preserves a UTF-8 BOM and uses CRLF if the original file contained CRLF, otherwise LF.

## Screenshots

![Daily plan in the Coddy System theme](screenshots/coddy-system.png)

[Light theme](screenshots/light.png) · [Narrow layout in Rosé Pine](screenshots/narrow-390.png)
