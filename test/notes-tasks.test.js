import { afterEach, expect, test, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { activate, dayStamp, tasks } from "../notes-tasks/main.js";

// Model the directory picker over real files, including its non-exclusive create.
function directory(path) {
  return {
    name: "Notebook",
    async *values() {
      for (const entry of await readdir(path, { withFileTypes: true })) {
        yield {
          name: entry.name,
          kind: entry.isDirectory() ? "directory" : "file",
        };
      }
    },
    async getFileHandle(name, { create } = {}) {
      const file = join(path, name);
      if (create) await writeFile(file, "", { flag: "a" });
      else
        await readFile(file).catch((error) => {
          if (error.code === "ENOENT")
            throw new DOMException(name, "NotFoundError");
          throw error;
        });
      return {
        name,
        async getFile() {
          const bytes = await readFile(file);
          return {
            size: bytes.length,
            arrayBuffer: async () => Uint8Array.from(bytes).buffer,
          };
        },
        async createWritable() {
          let text;
          return {
            write: (value) => {
              text = value;
            },
            close: () => writeFile(file, text),
            abort() {},
          };
        },
      };
    },
  };
}

const root = document.createElement("div");
const find = (selector) => root.querySelector(selector);
const click = (text) =>
  [...root.querySelectorAll("button")]
    .find(
      (b) => (b.getAttribute("aria-label") || b.textContent.trim()) === text,
    )
    .click();
function input(selector, value) {
  const field = find(selector);
  field.value = value;
  field.dispatchEvent(new Event("input"));
}
let path, close, panel, deactivate, changeLanguage;
async function open() {
  document.body.append(root);
  path = await mkdtemp(join(tmpdir(), "notes-"));
  vi.stubGlobal(
    "showDirectoryPicker",
    vi.fn(async () => directory(path)),
  );
  const handle = { update: vi.fn(), remove: vi.fn() };
  let locale = "en";
  deactivate = activate({
    i18n: {
      locale: () => locale,
      onChange(fn) {
        changeLanguage = (lang) => {
          locale = lang;
          fn();
        };
        return handle;
      },
    },
    ui: {
      registerPanel: (value) => {
        panel = value;
        return handle;
      },
      registerMenuItem: () => handle,
    },
  });
  close = panel.mount(root);
  click("Choose folder");
  await vi.waitFor(() => expect(root.textContent).toContain("Notebook"));
}
afterEach(async () => {
  close?.();
  deactivate?.();
  root.remove();
  vi.unstubAllGlobals();
  if (path) await rm(path, { recursive: true, force: true });
});

test("today uses local calendar fields, including leading zeroes", () => {
  expect(dayStamp(new Date(2026, 0, 3, 0, 1))).toBe("2026-01-03");
});

test("checkbox offsets exclude fenced examples and preserve nested markers", () => {
  const text = "```md\n- [ ] demo\n```\n  * [X] ship\r\n- [ ] next";
  expect(tasks(text)).toEqual([
    { label: "ship", done: true, offset: text.indexOf("X") },
    { label: "next", done: false, offset: text.lastIndexOf("[") + 1 },
  ]);
});

test("creates one daily plan, adds and checks a task, reopens without resetting it", async () => {
  await open();
  const date = dayStamp(new Date());
  const file = join(path, `${date}.md`);
  click("Today");
  await vi.waitFor(() => expect(find("textarea").value).toContain(date));
  input("[name=task]", "Send report");
  click("Add");
  await vi.waitFor(() => expect(find("[type=checkbox]")).toBeTruthy());
  find("[type=checkbox]").click();
  click("Save");
  await vi.waitFor(async () =>
    expect(await readFile(file, "utf8")).toContain("- [x] Send report"),
  );
  await writeFile(file, "# Updated outside\n- [x] Send report");
  click("Today");
  await vi.waitFor(() =>
    expect(find("textarea").value).toBe("# Updated outside\n- [x] Send report"),
  );
  expect(await readdir(path)).toEqual([`${date}.md`]);
});

test("creates a text note, rejects traversal and keeps unsaved edits on conflict", async () => {
  await open();
  click("New note");
  input("[name=filename]", "../bad");
  click("Create");
  expect(find("[role=alert]").textContent).toBeTruthy();
  input("[name=filename]", "Trial.txt");
  click("Create");
  await vi.waitFor(() =>
    expect(find(".nt-name").textContent).toBe("Trial.txt"),
  );
  const file = join(path, "Trial.txt");
  input("textarea", "draft");
  await writeFile(file, "changed elsewhere");
  click("Save");
  await vi.waitFor(() =>
    expect(find("[role=alert]").textContent).toMatch(/changed/i),
  );
  expect(await readFile(file, "utf8")).toBe("changed elsewhere");
  close();
  close = panel.mount(root);
  expect(find("textarea").value).toBe("draft");
});

test("adds .md, refuses duplicate names and updates labels without losing edits", async () => {
  await open();
  click("New note");
  input("[name=filename]", "Test");
  click("Create");
  await vi.waitFor(() => expect(find("textarea").value).toBe("# Test\n\n"));
  input("textarea", "# Edited");
  changeLanguage("ru");
  expect(find("[data-act=new]").title).toBe("Новая заметка");
  expect(find("textarea").value).toBe("# Edited");
  click("Новая заметка");
  input("[name=filename]", "Test.md");
  click("Создать");
  await vi.waitFor(() =>
    expect(find("[role=alert]").textContent).toContain("уже есть"),
  );
  expect(await readFile(join(path, "Test.md"), "utf8")).toBe("# Edited");
});

test("checks a task without changing the BOM, CRLF or text around it", async () => {
  await open();
  const file = join(path, "Check.md");
  const original = "\uFEFF# Status\r\n\r\n- [ ] <img src=x>\r\n";
  await writeFile(file, original);
  find("[data-act=refresh]").click();
  await vi.waitFor(() => expect(find(".nt-list button")).toBeTruthy());
  click("Check.md");
  await vi.waitFor(() => expect(find("[type=checkbox]")).toBeTruthy());
  expect(find("img")).toBeNull();
  find("[type=checkbox]").click();
  click("Save");
  await vi.waitFor(async () =>
    expect(await readFile(file, "utf8")).toBe(original.replace("[ ]", "[x]")),
  );
});

test("controls use icons with localized accessible names and tooltips", async () => {
  await open();
  for (const button of root.querySelectorAll("button:not(.nt-list button)")) {
    expect(button.querySelector("svg[aria-hidden=true]")).toBeTruthy();
    if (!button.matches(".nt-location"))
      expect(button.textContent.trim()).toBe("");
    expect(button.getAttribute("aria-label")).toBeTruthy();
    expect(button.title).toContain(button.getAttribute("aria-label"));
  }
  changeLanguage("ru");
  expect(find("[data-act=today]").title).toBe("План на сегодня");
});

test("places actions in their own panes and previews the draft without writing it", async () => {
  await open();
  expect(find(".nt-bar")).toBeNull();
  expect(find(".nt-browser [data-act=today]")).toBeTruthy();
  expect(find(".nt-browser [data-act=new]")).toBeTruthy();
  click("Today");
  await vi.waitFor(() => expect(find("textarea").value).toContain("# "));
  const file = join(path, find(".nt-name").textContent);
  const initial = await readFile(file, "utf8");
  const draft =
    "# Plan\n\n**Check** `version`\n\n- [ ] Ship\n\n| A | B |\n|---|---|\n|1|2|";
  input("textarea", draft);
  find("textarea").setSelectionRange(2, 6);
  click("Reading view");
  expect(find("textarea").hidden).toBe(true);
  expect(find(".nt-preview h1").textContent).toBe("Plan");
  expect(find(".nt-preview strong").textContent).toBe("Check");
  expect(find(".nt-preview code").textContent).toBe("version");
  expect(find(".nt-preview td").textContent).toBe("1");
  expect(await readFile(file, "utf8")).toBe(initial);
  changeLanguage("ru");
  expect(find(".nt-editor [data-act=view]").title).toContain("Редактировать");
  find(".nt-items input").click();
  expect(find(".nt-preview input").checked).toBe(true);
  find(".nt-preview").dispatchEvent(
    new KeyboardEvent("keydown", {
      code: "KeyE",
      ctrlKey: true,
      bubbles: true,
    }),
  );
  expect(find("textarea").hidden).toBe(false);
  expect(find("textarea").selectionStart).toBe(2);
  expect(find("textarea").selectionEnd).toBe(6);
  expect(find("textarea").value).toBe(draft.replace("[ ]", "[x]"));
  expect(await readFile(file, "utf8")).toBe(initial);
});

test("preview never loads images or runs embedded HTML and allows only external web links", async () => {
  await open();
  click("Today");
  await vi.waitFor(() => expect(find("textarea").value).toContain("# "));
  input(
    "textarea",
    "<img src=x onerror=alert(1)>\n\n![x](https://example.org/a.png) [bad](javascript:alert(1)) [relative](/settings) [link](https://example.org)\n\n<script>bad()</script>",
  );
  click("Reading view");
  expect(
    find(".nt-preview img, .nt-preview script, .nt-preview [onerror]"),
  ).toBeNull();
  expect(root.querySelectorAll(".nt-preview a[href]")).toHaveLength(1);
  expect(find(".nt-preview a[href]").rel).toContain("noreferrer");
  click("New note");
  input("[name=filename]", "Plain.txt");
  click("Create");
  await vi.waitFor(() =>
    expect(find(".nt-name").textContent).toBe("Plain.txt"),
  );
  expect(find("[data-act=view]").hidden).toBe(true);
  expect(find("textarea").hidden).toBe(false);
});

test("returning from Files keeps reading mode and the unsaved draft", async () => {
  await open();
  click("Today");
  await vi.waitFor(() => expect(find("textarea").value).toContain("# "));
  const name = find(".nt-name").textContent;
  input("textarea", "# Draft");
  click("Reading view");
  expect(find("[data-act=tasks]").getAttribute("aria-expanded")).toBe("false");
  click("Toggle tasks");
  expect(find("[data-act=tasks]").getAttribute("aria-expanded")).toBe("true");
  click("Files");
  click(name);
  expect(find(".nt-preview").hidden).toBe(false);
  expect(find(".nt-preview h1").textContent).toBe("Draft");
  expect(await readFile(join(path, name), "utf8")).not.toContain("Draft");
});
