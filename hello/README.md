# Hello extension

Load HTML and CSS assets and display live theme colors.

![Hello extension](preview.png)

*Extension UI rendered in Chromium with a test host and sample data.*

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c hello.zip manifest.json main.js panel.html style.css
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Choose **Extensions > Open counter**. Click the button and check the menu title: it now includes the count. Switch themes to see the theme ID and swatches update. Closing the page removes the theme subscription.

The page reads `panel.html` through `api.assets.text` and uses the packaged stylesheet. Keep both at the archive root. The counter resets on mount. The menu label changes on the next click.

## Test

From the repository root, run `npm test -- hello/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
