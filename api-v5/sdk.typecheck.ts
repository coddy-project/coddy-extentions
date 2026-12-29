import type { CoddyViews, Controller, View } from "./sdk";

declare const ui: CoddyViews["ui"];
const list: Controller = {
  render: () => ui.VirtualList("list", 1),
  range: () => ({ rows: [ui.Text("row", { key: "item" })] }),
};
const input: View = ui.Input("Question", "reply", { draft: true });
const button: View = ui.Button("Open", "open");
const invalid: View = {
  type: "button",
  label: "Open",
  action: "open",
  // @ts-expect-error Only inputs can create a draft.
  draft: true,
};
// @ts-expect-error A keyed row cannot be returned as the panel root.
const root: View = ui.Text("row", { key: "item" });
// @ts-expect-error A list row must carry its stable key.
const missingKey: Controller["range"] = () => ({ rows: [ui.Text("row")] });
void [list, input, button, invalid, root, missingKey];
