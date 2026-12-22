# Theme Lab

Adjust the palette live and save color overrides.

![Hue + saturation to Live preview to Saved palette](preview.svg)

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c theme-lab.zip manifest.json main.js style.css
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Open **Extensions > Theme Lab**. Move the hue, saturation or lightness sliders and watch the app repaint. Pick a specific token to override its color. Select **Reset** to clear the adjustments.

The panel uses `coddy.theme.parseColor` and `formatColor` to transform theme tokens. It requires `config.write` because it saves the shift and overrides under `extension_values.theme-lab` on the server. Reset before disabling if you want to discard those settings.

## Test

From the repository root, run `npm test -- theme-lab/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
