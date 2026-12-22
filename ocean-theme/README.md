# Ocean Theme

Add a dark blue theme to Appearance.

![Appearance to Ocean to #082f49  #38bdf8](preview.svg)

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c ocean-theme.zip manifest.json main.js ocean.css
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Open **Settings > Appearance** and select **Ocean**. Look for pale text and cyan accents on a deep blue background. Switch to a built-in theme to compare.

The `themes` entry supplies the swatch and loads `ocean.css` on selection. Keep the UI entry in the ZIP even though the palette lives in CSS. Removing the active theme restores the built-in dark theme.

## Test

From the repository root, run `npm test -- ocean-theme/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
