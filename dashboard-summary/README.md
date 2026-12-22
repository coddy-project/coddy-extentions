# Dashboard summary

![Waiting: 1 to Error: 1 to Needs attention: 2](preview.svg)

An API 1 example for a Coddy version that declares the `dashboard.toolbar` host feature. It adds a compact button to that anchor, reads `GET /coddy/dashboard?all=true` once when the dashboard opens and again when clicked, and counts sessions in `waiting` or `error`. It does not poll or call providers. A failed read can be retried by clicking the button.

In Settings → Dashboard, the extension adds **Summary label** (`summary-label`) and renames the host's `refresh_interval_seconds` row to **Session polling interval (seconds)**. The label is read when the dashboard opens; the host setting controls the host's session polling, not this extension's refresh.

From this directory, create a ZIP with both files at the archive root:

```sh
python -m zipfile -c dashboard-summary.zip manifest.json main.js
```

Install and enable it under Settings → Extensions, then open the dashboard. The required host feature prevents activation on a version without the anchor.

## Test

From the repository root, run `npm test -- dashboard-summary/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
