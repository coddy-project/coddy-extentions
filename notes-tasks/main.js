import { renderPreview } from "./preview.js";

const supported = /\.(md|txt)$/i;
const limit = 2 * 1024 * 1024;

export function dayStamp(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Keep source positions so a click replaces just the character inside the brackets.
export function tasks(text) {
  const rows = [];
  let fence = "",
    start = 0;
  for (const line of text.split("\n")) {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
    } else if (!fence) {
      const match = /^\s*[-+*]\s+\[([ xX])\]\s+(.+)$/.exec(line.trimEnd());
      if (match)
        rows.push({
          label: match[2],
          done: match[1] !== " ",
          offset: start + line.indexOf("[") + 1,
        });
    }
    start += line.length + 1;
  }
  return rows;
}

function checkSize(size, t) {
  if (size > limit) throw Error(t("File exceeds 2 MiB.", "Файл больше 2 МиБ."));
}

async function read(handle, t) {
  const file = await handle.getFile();
  checkSize(file.size, t);
  const bytes = await file.arrayBuffer();
  try {
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    if (!text.includes("\0")) return text;
  } catch (error) {
    if (error.name !== "TypeError") throw error;
  }
  throw Error(t("Open a UTF-8 text file.", "Выберите текстовый файл в UTF-8."));
}

async function write(handle, previous, text, t) {
  checkSize(new TextEncoder().encode(text).length, t);
  const stream = await handle.createWritable({ mode: "exclusive" });
  try {
    if ((await read(handle, t)) !== previous) {
      throw Error(
        t(
          "File changed on disk. Copy your edits before reloading.",
          "Файл изменился на диске. Скопируйте свои правки перед перезагрузкой файла.",
        ),
      );
    }
    await stream.write(text);
  } catch (error) {
    await stream.abort();
    throw error;
  }
  await stream.close();
}

const icons = {
  expand: "M6 9l6 6 6-6",
  book: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
  pencil: "M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6",
  note: "M5 3h9l5 5v13H5ZM14 3v6h5M9 14h6m-3-3v6",
  save: "M4 3h13l4 4v14H3V3ZM8 3v6h8V3M7 21v-8h10v8",
  close: "M6 6l12 12M6 18L18 6",
  sidebar: "M3 4h18v16H3ZM10 4v16",
  open: "M3 18V5h7l2 3h8v3M3 19l3-8h16l-3 8Z",
  folder: "M3 19V5h7l2 3h9v11Z",
  file: "M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h4",
  calendar: "M3 6h18v15H3ZM7 3v5m10-5v5M3 11h18M8 16h2",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 11a8 8 0 1 0-2 7M20 5v6h-6",
  up: "M12 20V4m-7 7 7-7 7 7",
  check: "M4 12l5 5L20 6",
};
function icon(key) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`;
}

// Only extension-owned strings enter this template. File data always uses textContent or value.
function layout(t) {
  const control = (key, label, attrs, shortcut = "") =>
    `<button ${attrs} aria-label="${label}" title="${label}${shortcut}">${icon(key)}</button>`;
  return `
    <div class="nt-welcome">
      <strong>${t("Open a local folder", "Откройте папку на устройстве")}</strong>
      <p>${t("Edit .md and .txt files directly on this device. Notes stay in the folder you choose.", "Редактируйте файлы .md и .txt прямо на устройстве. Заметки останутся в выбранной папке.")}</p>
      ${control("open", t("Choose folder", "Выбрать папку"), 'class="nt-primary" data-act="choose"')}
    </div>
    <div role="alert"></div>
    <div class="nt-desk" hidden>
      <section class="nt-browser">
        <div class="nt-line">
          ${control("open", t("Change folder", "Сменить папку"), 'data-act="choose" class="nt-location"')}
          ${control("note", t("New note", "Новая заметка"), 'data-act="new"')}
          ${control("calendar", t("Today", "План на сегодня"), 'data-act="today"')}
        </div>
        <div class="nt-search">
          ${control("up", t("Parent folder", "На уровень выше"), 'data-act="up" hidden')}
          ${icon("search")}
          <input type="search" placeholder="${t("Find a file", "Поиск по имени")}" aria-label="${t("Find a file", "Поиск по имени")}">
          ${control("refresh", t("Refresh file list", "Обновить список файлов"), 'data-act="refresh"')}
        </div>
        <form class="nt-new" hidden>
          <input name="filename" aria-label="${t("File name", "Имя файла")}" placeholder="${t("Note name", "Название заметки")}.md" required>
          ${control("check", t("Create", "Создать"), 'type="submit"')}
          ${control("close", t("Cancel", "Отмена"), 'type="button" data-act="cancel"')}
        </form>
        <div class="nt-list"></div>
      </section>
      <div class="nt-empty">${t("Open a file, create a note or start a daily plan.", "Откройте файл, создайте заметку или начните план на сегодня.")}</div>
      <section class="nt-editor" hidden>
        <div class="nt-line">
          ${control("sidebar", t("Files", "Файлы"), 'data-act="files" class="nt-toggle"')}
          <strong class="nt-name"></strong>
          ${control("book", t("Reading view", "Режим чтения"), 'data-act="view"', " (Ctrl / Cmd + E)")}
          ${control("refresh", t("Reload file", "Загрузить с диска"), 'data-act="reload"')}
          ${control("save", t("Save", "Сохранить"), 'data-act="save"', " (Ctrl / Cmd + S)")}
        </div>
        <textarea aria-label="${t("Note", "Заметка")}" placeholder="${t("Write a note…", "Введите текст…")}"></textarea>
        <article class="nt-preview" tabindex="0" hidden></article>
        <div class="nt-state" role="status"></div>
      </section>
      <section class="nt-tasks" hidden>
        <div class="nt-line"><strong>${t("Tasks", "Задачи")}</strong><span class="nt-count"></span><progress aria-label="${t("Completed", "Выполнено")}"></progress>${control("expand", t("Toggle tasks", "Свернуть или развернуть задачи"), 'data-act="tasks" aria-expanded="true"')}</div>
        <form class="nt-add">
          <input name="task" aria-label="${t("New task", "Новая задача")}" placeholder="${t("New task", "Новая задача")}" required>
          ${control("plus", t("Add", "Добавить"), 'type="submit"')}
        </form>
        <div class="nt-items"></div>
      </section>
    </div>`;
}

function notebook(t) {
  const box = document.createElement("div");
  box.className = "nt-notes";
  // Bind only the static UI strings. Changing locale must not recreate the editor.
  const messages = [];
  box.innerHTML = layout((en, ru) => {
    messages.push(() => t(en, ru));
    return `@${messages.length - 1}@`;
  });
  const labels = [];
  function bind(node, key) {
    const source = node[key];
    if (!source.includes("@")) return;
    labels.push(() => {
      node[key] = source.replace(/@(\d+)@/g, (_, id) => messages[id]());
    });
  }
  for (const element of box.querySelectorAll("*")) {
    for (const attr of element.attributes) bind(attr, "value");
    for (const child of element.childNodes)
      if (child.nodeType === Node.TEXT_NODE) bind(child, "textContent");
  }
  const $ = (selector) => box.querySelector(selector);
  const act = (name) => $(`[data-act=${name}]`);
  const editor = $("textarea"),
    search = $("[type=search]"),
    filename = $("[name=filename]");
  const alert = $("[role=alert]");
  const path = document.createElement("span");
  path.className = "nt-path";
  $(".nt-location").append(path);
  const preview = $(".nt-preview");
  let folders = [],
    entries = [],
    current,
    busy = false;
  const folder = () => folders.at(-1);
  const dirty = () => current && current.draft !== current.initial;
  const leave = (event) => {
    if (dirty()) {
      event.preventDefault();
      event.returnValue = true;
    }
  };
  window.addEventListener("beforeunload", leave);

  function status() {
    act("save").disabled = !dirty() || busy;
    $(".nt-state").textContent = dirty()
      ? t("Unsaved changes", "Есть несохранённые изменения")
      : t("Saved", "Сохранено");
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    const focus = document.activeElement;
    box.inert = true;
    alert.textContent = "";
    try {
      await action();
    } catch (error) {
      alert.textContent = error.message || String(error);
    } finally {
      busy = false;
      box.inert = false;
      status();
      if (box.contains(focus)) focus.focus({ preventScroll: true });
    }
  }
  function viewLabel() {
    const label = editor.hidden
      ? t("Edit", "Редактировать")
      : t("Reading view", "Режим чтения");
    act("view").innerHTML = icon(editor.hidden ? "pencil" : "book");
    act("view").setAttribute("aria-label", label);
    act("view").title = label + " (Ctrl / Cmd + E)";
  }
  function paintPreview() {
    try {
      renderPreview(preview, editor.value);
    } catch (error) {
      preview.textContent =
        t("Could not render Markdown. ", "Не удалось показать Markdown. ") +
        error.message;
    }
  }
  function expandTasks(expanded) {
    act("tasks").setAttribute("aria-expanded", String(expanded));
  }
  act("tasks").onclick = () =>
    expandTasks(act("tasks").getAttribute("aria-expanded") !== "true");
  function toggleView() {
    if (!current || act("view").hidden) return;
    const reading = !editor.hidden;
    if (reading) paintPreview();
    editor.hidden = reading;
    preview.hidden = !reading;
    expandTasks(!reading);
    viewLabel();
    (reading ? preview : editor).focus({ preventScroll: true });
  }
  act("view").onclick = toggleView;
  function resetView() {
    editor.hidden = false;
    preview.hidden = true;
    preview.replaceChildren();
    expandTasks(true);
    act("view").hidden = !current || !/\.md$/i.test(current.handle.name);
    viewLabel();
  }
  function showTasks() {
    const rows = tasks(editor.value);
    const done = rows.filter((row) => row.done).length;
    $(".nt-count").textContent = `${done} / ${rows.length}`;
    $("progress").max = rows.length || 1;
    $("progress").value = done;
    const items = $(".nt-items");
    items.replaceChildren();
    if (!rows.length)
      items.textContent = t(
        "Add a task here or type - [ ] in the note.",
        "Добавьте задачу здесь или введите - [ ] в заметке.",
      );
    for (const row of rows) {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = row.done;
      check.onchange = () => {
        editor.setRangeText(
          check.checked ? "x" : " ",
          row.offset,
          row.offset + 1,
          "preserve",
        );
        changed();
        items
          .querySelectorAll("input")
          [rows.indexOf(row)]?.focus({ preventScroll: true });
      };
      label.append(check, row.label);
      items.append(label);
    }
  }
  function changed() {
    current.draft = editor.value;
    if (editor.hidden) paintPreview();
    showTasks();
    status();
  }
  editor.oninput = changed;
  $(".nt-add").onsubmit = (event) => {
    event.preventDefault();
    const input = $("[name=task]");
    if (!input.value.trim()) return;
    if (editor.value && !editor.value.endsWith("\n")) editor.value += "\n";
    editor.value += `- [ ] ${input.value.trim()}\n`;
    input.value = "";
    input.focus();
    changed();
    $(".nt-items").scrollTop = $(".nt-items").scrollHeight;
  };
  async function save() {
    if (!dirty()) return;
    const draft = current.draft;
    const text = current.bom + draft.replaceAll("\n", current.eol);
    await write(current.handle, current.raw, text, t);
    current.raw = text;
    current.initial = draft;
  }
  act("save").onclick = () => run(save);
  box.onkeydown = (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey)
      return;
    if (
      event.code === "KeyE" &&
      current &&
      !act("view").hidden &&
      !event.target.matches("input:not([type=checkbox])")
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggleView();
    }
    if (event.code === "KeyS") {
      event.preventDefault();
      event.stopPropagation();
      run(save);
    }
  };

  function showFiles() {
    const list = $(".nt-list");
    list.replaceChildren();
    const term = search.value.toLowerCase();
    for (const entry of entries) {
      if (!entry.name.toLowerCase().includes(term)) continue;
      const dir = entry.kind === "directory";
      const button = document.createElement("button");
      button.innerHTML = icon(dir ? "folder" : "file");
      const name = document.createElement("span");
      name.textContent = button.title = entry.name;
      button.append(name);
      if (current?.handle.name === entry.name)
        button.setAttribute("aria-current", "true");
      button.onclick = () =>
        run(async () => {
          if (current?.handle.name === entry.name && !dir) {
            box.classList.remove("nt-files");
            $(".nt-new").hidden = true;
            return;
          }
          await save();
          if (dir)
            await browse([
              ...folders,
              await folder().getDirectoryHandle(entry.name),
            ]);
          else await open(await folder().getFileHandle(entry.name));
        });
      list.append(button);
    }
    if (!list.childElementCount)
      list.textContent = term
        ? t("No matches", "Ничего не найдено")
        : t("No notes yet", "Заметок пока нет");
  }
  search.oninput = showFiles;
  async function browse(stack, refresh = false) {
    const found = [];
    for await (const entry of stack.at(-1).values()) {
      if (
        !entry.name.startsWith(".") &&
        (entry.kind === "directory" || supported.test(entry.name))
      )
        found.push(entry);
    }
    entries = found.sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
    );
    folders = stack;
    path.textContent = folder().name;
    path.title = folders.map((d) => d.name).join(" / ");
    act("up").hidden = stack.length === 1;
    $(".nt-welcome").hidden = true;
    $(".nt-desk").hidden = false;
    if (!refresh) {
      current = null;
      resetView();
      editor.value = "";
      $(".nt-name").textContent = $(".nt-name").title = "";
      $(".nt-items").replaceChildren();
      $("[name=task]").value = "";
      filename.value = "";
      $(".nt-new").hidden = true;
      $(".nt-editor").hidden = $(".nt-tasks").hidden = true;
      $(".nt-empty").hidden = false;
      search.value = "";
      box.classList.add("nt-files");
    }
    showFiles();
  }
  for (const button of box.querySelectorAll("[data-act=choose]")) {
    button.onclick = () =>
      run(async () => {
        let selected;
        try {
          selected = await window.showDirectoryPicker({
            id: "notes-tasks",
            mode: "readwrite",
          });
        } catch (error) {
          if (error.name === "AbortError") return;
          throw error;
        }
        await save();
        await browse([selected]);
      });
  }
  function translate() {
    for (const paint of labels) paint();
    if (folder()) showFiles();
    if (current) {
      viewLabel();
      showTasks();
      status();
    }
    if (window.showDirectoryPicker) return;
    act("choose").hidden = true;
    $(".nt-welcome p").textContent = t(
      "Open Coddy in desktop Chrome or Edge over HTTPS or localhost to choose a folder.",
      "Для выбора папки откройте Coddy в Chrome или Edge на компьютере через HTTPS или localhost.",
    );
  }
  translate();
  act("refresh").onclick = () => run(() => browse(folders, true));
  act("up").onclick = () =>
    run(async () => {
      await save();
      await browse(folders.slice(0, -1));
    });
  act("files").onclick = () => {
    if (current) box.classList.toggle("nt-files");
  };
  act("new").onclick = () => {
    $(".nt-new").hidden = false;
    filename.value = "";
    filename.focus();
  };
  act("cancel").onclick = () => {
    $(".nt-new").hidden = true;
    alert.textContent = "";
  };

  async function open(handle) {
    const raw = await read(handle, t);
    editor.value = raw.replace(/^\uFEFF/, "");
    current = {
      handle,
      raw,
      bom: raw.startsWith("\uFEFF") ? "\uFEFF" : "",
      eol: raw.includes("\r\n") ? "\r\n" : "\n",
      initial: editor.value,
      draft: editor.value,
    };
    resetView();
    $(".nt-name").textContent = $(".nt-name").title = handle.name;
    $(".nt-empty").hidden = $(".nt-new").hidden = true;
    $(".nt-editor").hidden = $(".nt-tasks").hidden = false;
    box.classList.remove("nt-files");
    $("[name=task]").value = "";
    showFiles();
    showTasks();
    editor.scrollTop = 0;
    editor.setSelectionRange(editor.value.length, editor.value.length);
  }
  act("reload").onclick = () => {
    if (
      !dirty() ||
      window.confirm(
        t(
          "Discard your changes and reload?",
          "Отменить свои правки и загрузить файл с диска?",
        ),
      )
    )
      run(() => open(current.handle));
  };
  async function create(name, template, daily) {
    await save();
    let handle;
    try {
      handle = await folder().getFileHandle(name);
    } catch (error) {
      if (error.name !== "NotFoundError") throw error;
    }
    if (handle && !daily)
      throw Error(
        t(
          "That name is taken. Choose another.",
          "Файл уже есть. Выберите другое имя.",
        ),
      );
    if (!handle) {
      handle = await folder().getFileHandle(name, { create: true });
      if (template) await write(handle, "", template, t);
    }
    search.value = "";
    await open(handle);
    await browse(folders, true);
  }
  $(".nt-new").onsubmit = (event) => {
    event.preventDefault();
    const name = filename.value.trim();
    if (!name || /^[.]|[\\/\x00-\x1f]/.test(name)) {
      alert.textContent = t(
        "Enter a file name without a path.",
        "Введите имя файла без пути.",
      );
      return;
    }
    run(() =>
      create(
        supported.test(name) ? name : `${name}.md`,
        /\.txt$/i.test(name) ? "" : `# ${name.replace(/\.md$/i, "")}\n\n`,
        false,
      ),
    ).then(() => {
      if ($(".nt-new").hidden) editor.focus();
    });
  };
  act("today").onclick = () => {
    const date = dayStamp(new Date());
    run(() =>
      create(`${date}.md`, `# ${date}\n\n## ${t("Tasks", "Задачи")}\n\n`, true),
    ).then(() => {
      if (!alert.textContent) $("[name=task]").focus();
    });
  };
  return {
    box,
    translate,
    dispose: () => window.removeEventListener("beforeunload", leave),
  };
}

export function activate(coddy) {
  const t = (en, ru) => (coddy.i18n.locale() === "ru" ? ru : en);
  const title = () => t("Notes & Tasks", "Заметки и задачи");
  // Closing a panel must not lose the folder grant or a draft. Keep both in this tab only.
  let book;
  const panel = coddy.ui.registerPanel({
    id: "notes",
    title: title(),
    placement: "full",
    mount(root) {
      book ??= notebook(t);
      root.append(book.box);
      return () => book.box.remove();
    },
  });
  const menu = coddy.ui.registerMenuItem({
    id: "open-notes",
    title: title(),
    onSelect: () => coddy.ui.openPanel("notes"),
  });
  const locale = coddy.i18n.onChange(() => {
    book?.translate();
    panel.update({ title: title() });
    menu.update({ title: title() });
  });
  return () => {
    book?.dispose();
    locale.remove();
    menu.remove();
    panel.remove();
  };
}
