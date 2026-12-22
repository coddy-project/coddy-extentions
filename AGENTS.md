# Contributing Coddy extensions

## Pick the host API

Read the nearest example, its tests and the [manifest schema](manifest.schema.json). Check the [SDK types](https://github.com/coddy-project/coddy-agent/blob/main/external/ui/src/ui/extensions/sdk.d.ts) at the host revision you target. Use the lowest API that supports the feature.

- API 1: create `<slug>/` at the repository root. Start with [first-extension](first-extension/) for a page or [hello](hello/) for assets.
- API 2: use a root folder for declarative modes or a WASM tool, scheduler task or channel. See [debug-mode](debug-mode/) and [wasm-backend](wasm-backend/).
- API 3: put each messenger in `messenger-extensions/<slug>/`. Follow the [adapter guide](messenger-extensions/README.md#implement-another-messenger). Register the package in the build allowlist and exercise the built ZIP in the integration suite.
- API 4: use `api-v4/<slug>/`. [The builder](api-v4/build.py) discovers manifests. Keep new examples optional unless the product requires them. See the [Studio guide](api-v4/README.md).

## Keep one package in one folder

1. Give `manifest.json` a unique stable `id` matching the new folder, a name, version and integer `api`. Declare the entry points, assets, required features and minimum permissions. Do not change existing IDs to match folder names. Never commit credentials or personal data.
2. Write a failing scenario beside the manifest, then implement the change. Use `main.test.ts` or `main.test.js` for Vitest, `main.node.mjs` for API 4 Node tests and `*_test.go` for Go. Test behavior and failure or cleanup paths. Use local fixtures, not a live provider. Keep `test/` for shared helpers and repository checks only. Do not add a central import list or append cases to another package's suite.
3. For UI code export `activate(coddy)` from `main.js`. Remove registrations, listeners and timers on disposal. Return a cleanup function from `mount` where needed. Use the SDK and theme tokens. Bundle dependencies into the entry module: the host imports a blob URL. Use `coddy.assets` for packaged files. Server requests through `coddy.net.fetch` resolve localhost on the Coddy host.
4. Write an English `README.md` in the folder. Show what changes, how to build, install and try it, required permissions, dependencies, limitations and the focused test command. Embed a local Markdown image with descriptive alt text. Prefer a real screenshot or GIF for UI; use a labeled SVG showing inputs and results when a screenshot would not explain the behavior. Remove sensitive data from captures.
5. Add one short line to the appropriate section of [README.md](README.md), linking to the folder with a trailing slash. Keep tutorials, previews and build instructions out of the catalog.

## Verify before opening a PR

Run commands from this repository's root. Clone `coddy-agent` beside it. The two jobs in [test.yml](.github/workflows/test.yml) pin **different** SDK commits. Use separate checkout pairs or switch a disposable SDK checkout between jobs. Both Go modules resolve `../../coddy-agent` relative to the module. `CODDY_AGENT_UI` overrides only Vitest's UI path.

For the first job use Node 22, Python 3 and the Go version from the pinned SDK:

```sh
(cd ../coddy-agent/external/ui && npm ci --ignore-scripts)
npm ci --ignore-scripts
npm test -- first-extension/  # replace with the package under test
npm run build:notes
npm test
go -C messenger-extensions test -race ./...
bash messenger-extensions/build.sh
bash messenger-extensions/test-packages.sh
```

For the API 4 job use the API 4 SDK revision:

```sh
node --test api-v4/*/*.node.mjs
go -C api-v4 test -race ./...
python3 api-v4/build.py
python3 api-v4/test-packages.py
```

Package only runtime files and required licenses. Put `manifest.json` at the ZIP root. Never archive a source folder recursively: tests, guides and previews belong outside the package. Inspect the archive with `python3 -m zipfile -l <file.zip>`. Try the ZIP in a disposable Coddy home under **Settings > Extensions**, review its digest and permissions, then check enable, use and disable. A rebuilt ZIP with a new digest needs approval again. Report which checks ran and any you could not run.
