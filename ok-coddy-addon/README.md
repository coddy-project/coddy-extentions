# OK Coddy Addon

Add a disco trick and a composer shortcut to the duck panel.

![Model   Disco to Invoke trick to Duck dances](preview.svg)

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c ok-coddy-addon.zip manifest.json main.js
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Enable [OK, coddy](../ok-coddy/) first and open its drawer. Click **Disco** after the model selector or use the extra trick button in the drawer. Both invoke `ok-coddy/tricks`. A footer note identifies the add-on. Without the host panel there is no duck to animate.

The composer control targets `host/model` instead of reordering the entire row. The add-on also renames the language setting to **Interface language**. Disabling it removes those contributions.

## Test

From the repository root, run `npm test -- ok-coddy-addon/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
