# NeuralDeep Setup

Configure a provider, proxy and model in one dialog.

![Key + proxy to Create provider to Model configured](preview.svg)

## Install

From this folder, build the API 1 package:

```sh
python3 -m zipfile -c neuraldeep-onboarding.zip manifest.json main.js style.css
```

In **Settings > Extensions**, install the ZIP, check its permissions and digest, then enable it.

## Try it

When no NeuralDeep provider exists, the setup panel opens automatically. Reopen it from **Extensions > NeuralDeep setup**. Paste a key for the configured hub, optionally enter a proxy address and credentials, then select **Create provider**. **Skip** closes the panel without saving.

The extension needs `config.write`. One `coddy.providers.upsert` call writes the provider by name and configures `neuraldeep/qwen3.6-35b-a3b`. The proxy URL can contain credentials. Keep keys, URLs with passwords and configuration dumps out of screenshots and commits.

## Test

From the repository root, run `npm test -- neuraldeep-onboarding/` after [setting up the test environment](../AGENTS.md#verify-before-opening-a-pr).
