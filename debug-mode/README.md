# Debug mode

Add a mode that asks for a diagnosis before edits.

![Reproduce to Isolate cause to Ask before edits](preview.svg)

## Install

From this folder, build the API 2 package:

```sh
python3 -m zipfile -c debug-mode.zip manifest.json debug.md
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Select **Debug** in the mode picker and describe a reproducible failure. The prompt asks the agent to collect evidence, narrow the causes and ask before editing. Check its diagnosis against the failing test before approving a change.

This mode uses the agent base but replaces its prompt with `debug.md`, including the `{{.Rules}}` placeholder. This is guidance for the model, not an access control. The manifest ID is `debug` and the mode ID is `debug/debug`. No JavaScript or backend runs.

## Test

From the repository root, run `npm test -- debug-mode/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
