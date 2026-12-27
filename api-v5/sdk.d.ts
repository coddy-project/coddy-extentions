/** Portable controller contract. No imports are needed by QuickJS at runtime. */
export type Surface = "web" | "cli";
export type Options = { surfaces?: Surface[] };
/** A key identifies a row returned by range. The host scopes its children to that row. */
export type RowOptions = Options & { key: string };
export type Drawing = {
  type: "draw";
  label: string;
  height: number;
  commands: { op: "text"; text: string; x: number; y: number }[];
  regions?: {
    id: string;
    label: string;
    /** Optional CLI shortcut. Use one printable Unicode code point, e.g. 'я'. */
    key?: string;
    rect: [number, number, number, number];
  }[];
};
type Content = Options &
  (
    | { type: "column" | "row" | "box"; children: View[] }
    | { type: "text" | "badge" | "diff" | "code"; text: string }
    | {
        type: "button";
        label: string;
        action: string;
        draft?: never;
      }
    | { type: "input"; label: string; action: string; draft?: boolean }
    | { type: "progress"; value: number }
    | { type: "sparkline"; values: number[] }
    | { type: "list"; id: string; count: number; renderer?: string }
    | { type: "wasm"; renderer: string }
    | Drawing
  );
export type View = Content & { key?: never };
export type ListRow = Content & { key: string };
export type Payload = {
  surface: Surface;
  viewport: { unit: "cell"; width: number; height: number };
  handler: string;
  revision: number;
  state: unknown;
  directory?: string;
  files?: string[];
  preview?: string;
  storage?: { value?: unknown; version: string };
};
/** Subscribe to history.gap to invalidate accumulated state when the host loses events. */
export type ViewEvent = {
  type: string;
  sequence: number;
  timestamp: number;
  turnId: number;
  data: Record<string, unknown>;
};
export type Input = {
  id: string;
  key: string;
  revision: number;
  rowKey?: string;
  x?: number;
  y?: number;
  value?: string;
};
export type Controller = {
  init?(p: Payload): void;
  onEvent?(e: ViewEvent): void;
  onInput?(
    input: Input,
    p: Payload,
  ): void | { state?: unknown; directory?: string; preview?: boolean };
  render(p: Payload): View;
  range?(
    p: Payload & { listId: string; range: { start: number; end: number } },
  ): { rows: ListRow[] };
};
export type CoddyViews = {
  views: { register(name: string, create: (p: Payload) => Controller): void };
  ui: {
    Text(text: string, props: RowOptions): ListRow;
    Text(text: string, props?: Options): View;
    Row(children: View[], props: RowOptions): ListRow;
    Row(children: View[], props?: Options): View;
    Column(children: View[], props: RowOptions): ListRow;
    Column(children: View[], props?: Options): View;
    Box(children: View[], props: RowOptions): ListRow;
    Box(children: View[], props?: Options): View;
    Button(label: string, action: string): View;
    Input(
      label: string,
      action: string,
      props: RowOptions & { draft?: boolean },
    ): ListRow;
    Input(
      label: string,
      action: string,
      props?: Options & { draft?: boolean },
    ): View;
    Progress(value: number): View;
    Sparkline(values: number[]): View;
    VirtualList(id: string, count: number, renderer?: string): View;
    Wasm(renderer: string): View;
  };
};
export type Facts = {
  surface: Surface;
  outcome: "completed";
  event: "turn.completed";
  targetState: "enabled" | "absent";
  captureSources: string[];
  changes?: { files: number; uiFiles: number };
};
export type RegisterPredicate = (
  name: string,
  test: (facts: Facts) => { show: boolean; reason?: string },
) => void;
