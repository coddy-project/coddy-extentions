# Policy Lab

Optional API 4 example (`optional/policy-lab.zip`), backend only. It demonstrates two stages of permission review (`PrePermissionDecision` and `PostPermissionDecision` hooks) and a delegated tool executor that turns matching file writes into a dry-run preview.

![Policy Lab pipeline](preview.svg)

## Prerequisites

Set `hooks.enable: true` in the Coddy configuration, otherwise hook contributions do not run. Use a throwaway folder to try it.

## Permission hooks

Both hooks match `run_command` and are `fail_closed` with a 5-second timeout. They only trigger on the *literal* single-argument call `{"command": "..."}` - a command prefix or extra arguments never match:

| Command | Stage | Decision |
| --- | --- | --- |
| `echo coddy-ask` | `policy.before` (before the model check) | `ask` - prompt the operator |
| `echo coddy-bypass` | `policy.before` | `bypass` - skip confirmation |
| `echo coddy-after` | `policy.after` (after the model check) | `ask` - force a prompt anyway |
| `echo coddy-after-bypass` | `policy.after` | `bypass` - skip even an unsafe verdict |

Every other `run_command` call returns an empty reply and keeps its existing policy.

## Preview executor

The `preview` executor handles `write`, `edit` and `apply_patch` calls, but only when `path` is exactly `coddy-preview.txt`. Instead of saving, it answers `handled` with a report like `Preview only. No changes saved. 0 -> 320 bytes, base version <v>` built from the host-supplied `preview.before`, `preview.after` and `preview.version`. Other paths are `declined` (the normal executor takes over), a missing preview is an `error`, and an unknown operation answers `deny`.

## Implementation

`handler.go` holds all decision logic as a pure function; `main_wasip1.go` is the ABI 1 glue - the host creates a new WASM instance per operation, calls `coddy_alloc` to place the request in linear memory, then `coddy_invoke` returns pointer and length of the JSON reply. Compiled to `backend.wasm` at packaging time with `GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared`.

## Manifest

- `required_features`: `hooks.run`, `permissions.decide`, `tools.execute`
- `permissions`: `hooks.run`, `permissions.decide`, `tools.execute`, `workspace.read`
- `contributes.hooks`: `PrePermissionDecision` and `PostPermissionDecision`, matcher `run_command`, `fail_closed`, 5 s timeout
- `contributes.tool_executors`: `preview` for `write`, `edit`, `apply_patch`, 5000 ms timeout
- `backend`: `wazero`, entry `backend.wasm`, ABI 1
- Files packaged: `manifest.json`, `backend.wasm`

## Testing

`handler_test.go` covers the literal-match rule, both stages, the preview report and the decline paths. `api-v4/test-packages.py` additionally invokes the compiled module through wazero in a real Coddy checkout.
