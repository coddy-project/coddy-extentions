export function activate(coddy) {
  const en = coddy.i18n.registerMessages("en", {
    label: "Needs attention", loading: "Loading…", error: "Unavailable - retry",
    refresh: "Refresh attention count", field: "Summary label",
    description: "Optional label for the attention count.", polling: "Session polling interval (seconds)",
  });
  const ru = coddy.i18n.registerMessages("ru", {
    label: "Требуют внимания", loading: "Загрузка…", error: "Нет данных - повторить",
    refresh: "Обновить число сессий", field: "Подпись сводки",
    description: "Необязательная подпись числа сессий, требующих внимания.", polling: "Интервал опроса сессий (секунды)",
  });
  const field = coddy.settings.registerField({
    id: "summary-label", section: "dashboard", title: coddy.i18n.t("field"),
    description: coddy.i18n.t("description"), type: "string", default: "",
  });
  let rename = coddy.settings.renameRow("dashboard", "refresh_interval_seconds", coddy.i18n.t("polling"));
  let disposeBox = () => {};
  let render = () => {};
  const language = coddy.i18n.onChange(() => {
    rename.remove();
    rename = coddy.settings.renameRow("dashboard", "refresh_interval_seconds", coddy.i18n.t("polling"));
    render();
  });
  const anchor = coddy.ui.onAnchor("dashboard.toolbar", (box) => {
    disposeBox();
    disposeBox = () => {};
    render = () => {};
    if (!box) return;
    const controller = new AbortController();
    const button = document.createElement("button");
    button.type = "button";
    button.className = "settings-btn";
    button.style.cssText = "max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    let label = "";
    let state = "loading";
    let count = 0;
    let busy = false;
    render = () => {
      button.title = coddy.i18n.t("refresh");
      button.textContent = state === "ready" ? `${label || coddy.i18n.t("label")}: ${count} ↻` : coddy.i18n.t(state);
    };
    const refresh = async () => {
      if (busy || controller.signal.aborted) return;
      busy = true;
      state = "loading";
      render();
      try {
        const response = await fetch("/coddy/dashboard?all=true", { signal: controller.signal, headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.sessions)) throw new Error("Invalid dashboard response");
        if (controller.signal.aborted) return;
        count = data.sessions.filter((session) => session.status === "waiting" || session.status === "error").length;
        state = "ready";
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Dashboard summary:", error);
        state = "error";
      } finally {
        busy = false;
        if (!controller.signal.aborted) render();
      }
    };
    button.addEventListener("click", refresh, { signal: controller.signal });
    box.append(button);
    disposeBox = () => { controller.abort(); button.remove(); };
    render();
    void refresh();
    coddy.settings.get("summary-label").then((value) => {
      if (!controller.signal.aborted && typeof value === "string") { label = value; render(); }
    }).catch((error) => { if (!controller.signal.aborted) console.error("Dashboard summary settings:", error); });
  });
  return () => { anchor.remove(); disposeBox(); language.remove(); rename.remove(); field.remove(); en.remove(); ru.remove(); };
}
