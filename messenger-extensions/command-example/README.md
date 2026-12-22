# Channel Command Example

A minimal example of declaring custom commands in an API 3 messenger package. It shows the two paths a command can take: answer immediately without a model call, or submit a prompt to the existing session. It does not connect to a messenger platform.

![Host command dispatch to a local message or an existing session turn](preview.svg)

## Build and configure

From the repository root, run `bash messenger-extensions/build.sh command-example`, then install `build/messenger-extensions/command-example.zip` using the [shared build and install guide](../README.md#build). There is no token, endpoint, or third-party account to configure. Use `command-example/main` in host policy; the shared [command instructions](../README.md#commands) describe the administrator requirement for contributed commands.

## Usage

Use a host integration or test harness that can issue a channel command for `command-example/main` as an admitted administrator. Supply the name and argument text separately. These are command examples, not shell commands and not messages to a live bot:

| Name | Arguments | Result |
| --- | --- | --- |
| `command-example-echo` | `hello` | Returns `command-example: hello` as a local message, without a model call. Outer whitespace is trimmed. |
| `command-example-prompt` | `hello` | Returns the prompt `Summarize the extension command example: hello` for the host to run as an ordinary turn in the existing session. The model's reply is not fixed and requires a configured model. |

[The manifest](manifest.json) declares both names under `contributes.commands` and sets `features.commands` on the messenger channel. The [`Command` method](adapter.go) returns a `Message` or a `Prompt`; the host interprets the result and owns the session. To adapt this pattern, register your command names and route them in `Command`, then add a real incoming transport and `Send` implementation if you want to use them from a chat.

## Permissions and limitations

The manifest requests only `channels.serve`, `channels.deliver`, and `channels.commands`. It has no network, secret, persistent-storage, or blob access. `Serve` waits for cancellation, and `Send` is a no-op. Installing the example alone therefore does not expose a chat, a webhook receiver, or a way to deliver a model reply to a platform.

## Tests

From `messenger-extensions/`, run `go test ./command-example`. The adapter test directly exercises the `Message` and `Prompt` returns; it does not invoke a model. The [shared ZIP smoke test](../README.md#build) loads the packaged guest and checks measurement through the SDK; it does not simulate chat input.
