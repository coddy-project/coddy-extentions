export function activate({ ui, views }) {
  views.register("main", () => {
    let activeTurn = null,
      incomplete = false,
      pending = [],
      edits = [],
      index = 0;
    return {
      onEvent({ type, data, turnId }) {
        if (type === "history.gap") {
          activeTurn = null;
          pending = [];
          edits = [];
          incomplete = true;
        } else if (type === "turn.started") {
          activeTurn = turnId;
          pending = [];
        } else if (type === "file.editApplied" && turnId === activeTurn) {
          pending.push(data);
          if (pending.length > 128) pending.shift();
        } else if (type === "turn.completed") {
          incomplete = turnId !== activeTurn;
          edits = incomplete ? [] : pending;
          index = 0;
          pending = [];
          activeTurn = null;
        }
      },
      onInput({ id }) {
        index = Math.max(
          0,
          Math.min(edits.length - 1, index + (id === "prev" ? -1 : 1)),
        );
      },
      render() {
        if (incomplete)
          return ui.Text("Edit history incomplete. Waiting for the next turn.");
        const edit = edits[index];
        if (!edit) return ui.Text("Waiting for a completed turn with edits");
        return ui.Column([
          ui.Text(
            index +
              1 +
              " / " +
              edits.length +
              "  " +
              edit.path.replace(
                /[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
                " ",
              ),
          ),
          {
            type: "diff",
            text: (edit.patch || "Preview unavailable").replace(
              /[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
              " ",
            ),
          },
          ui.Row([ui.Button("Previous", "prev"), ui.Button("Next", "next")]),
        ]);
      },
    };
  });
}
