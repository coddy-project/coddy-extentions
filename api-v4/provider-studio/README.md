# Provider Studio

Optional API 4 example (`optional/provider-studio.zip`). It demonstrates the provider-registration and onboarding-customization APIs by adding a local inference provider and reshaping the first-run setup cards.

![Provider Studio overview](preview.svg)

## What it adds

- `coddy.providers.register` a provider `studio` labelled **Studio Local**, type `openai`, pointing at `http://127.0.0.1:11434/v1` with model `qwen3:8b` - an OpenAI-compatible server expected to run on the Coddy host (Ollama's default shape; edit `apiBase`/`model` in `main.js` before packaging for another deployment).
- `coddy.providers.configureList` putting `studio` first in Settings, before `anthropic` and `openai`.
- `coddy.onboarding.configure` (`id: first-run`): the setup shows four cards - `studio`, `compatible`, `openai`, `anthropic` - with `studio` and `compatible` ordered first. The Studio card hides the API-key field, marks **Local model** required and keeps the server URL editable; the Compatible card requires a **Gateway key** and labels the URL **Gateway URL**.
- Two extra onboarding fields on the Studio card via `coddy.onboarding.registerField`: **Workspace name** (text, placeholder "Studio") and **Starting view** (select: Code / Chat).

## What happens to the answers

The extension never sees the provider credentials - keys and URLs go to the host's own connection settings. The two extra fields are non-secret preferences stored under `extension_values.provider-studio`, which a distribution (or the extension itself) can read back with `coddy.settings.get`. They are samples: they do not switch folders or tabs by themselves.

## Try it

```sh
python api-v4/build.py
```

Install `build/extensions-v4/optional/provider-studio.zip` in **Settings > Extensions**, then restart onboarding from **Settings > Appearance**. Pick **Studio Local** to see the keyless card, or **OpenAI-compatible** to see the gateway variant. Disabling the extension restores the default provider catalog; connections you saved remain in Settings.

## Manifest

- `required_features`: `providers.register.v1`, `onboarding.providers.v1`
- `permissions`: `ui.alter`, `config.write`
- Files packaged: `manifest.json`, `main.js`
