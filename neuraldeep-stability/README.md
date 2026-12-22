# NeuralDeep Stability

See uptime history in the provider settings.

![Provider settings to Uptime API to Daily history](preview.svg)

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c neuraldeep-stability.zip manifest.json main.js style.css
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

Expand a provider of type `neuraldeep` in Settings. The **Stability** block shows service status, uptime per component and daily history. Other provider types do not get this block.

The Coddy server needs network access to `https://status.neuraldeep.ru/api/v2/uptime.json`. If the request fails, retry from the block. The numbers describe the service, not the success rate of your own prompts.

## Test

From the repository root, run `npm test -- neuraldeep-stability/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
