<div align="center">

<img src="docs/assets/logo.svg" alt="argali, a wild mountain sheep" width="160">

# argali

**A coding agent for your terminal that runs on your own Ollama models.**<br>
No cloud, no API keys, no telemetry, no dependencies.

![License](https://img.shields.io/badge/license-Apache%202.0-blue)
![Node](https://img.shields.io/badge/node-%E2%89%A520-green)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

</div>

---

## What it does

You describe a task in plain language. The agent reads your code, makes changes (showing each diff for your approval), runs your tests in a sandbox, and keeps going until the task is done or it needs you.

```text
> the test in @tests/test_cart.py fails, find out why and fix it
● run_command python3 -m unittest -q          ⎿ exited with code 1
● read_file cart.py                           ⎿ 17 lines
● edit_file cart.py
-        return sum(item.price for item in self.items)
+        return sum(item.price * item.quantity for item in self.items)
? Permission required: Write cart.py   Allow? [y/N] y
● run_command python3 -m unittest -q          ⎿ exited with code 0
I fixed total() to multiply price by quantity. The test now passes.
qwen3:8b · context 15% · 18.8s
```

<details>
<summary>Full session as recorded</summary>

```text
> the test in @tests/test_cart.py fails, find out why and fix it. Run it with: python3 -m unittest -q
Attached: tests/test_cart.py
● run_command python3 -m unittest -q tests/test_cart.py
? Permission required: Run command: python3 -m unittest -q tests/test_cart.py
Allow? [y/N] (a = always allow this exact command) y
  ⎿ Command exited with code 1
The test failure indicates that the total() method in the Cart class is returning 3.5 instead
of the expected 7.5. This suggests that the quantity of items is not being correctly accounted for.
● read_file cart.py
  ⎿ 17 lines
● edit_file cart.py
--- a/cart.py
+++ b/cart.py
@@ -13,4 +13,4 @@
         self.items.append(item)

     def total(self):
-        return sum(item.price for item in self.items)
+        return sum(item.price * item.quantity for item in self.items)
? Permission required: Write cart.py
Allow? [y/N] (a = allow all edits this session) y
[checkpoint 132a42c830 saved; /restore 132a42c830 undoes this request's changes]
  ⎿ Edited cart.py: replaced 1 occurrence(s)
● run_command python3 -m unittest -q tests/test_cart.py
? Permission required: Run command: python3 -m unittest -q tests/test_cart.py
Allow? [y/N] (a = always allow this exact command) y
  ⎿ Command exited with code 0
I fixed the total method in cart.py to multiply the price of each item by its quantity before
summing them up. The test now passes.
qwen3:8b · context 15% · 18.8s
```

Recorded with `qwen3:8b` (Q4_K_M) on a home GPU server. The model's prose is shortened and lines are wrapped; tool calls, diffs and timing are as recorded.

</details>

## Why use it

- **Built for small local models.** 7–14B models make mistakes that cloud models don't: tool calls written as text, malformed JSON, endless loops, overflowing context. The agent repairs or rejects these instead of showing you garbage. Models without native tool support still work.
- **Safe by default.** You approve every edit and command. Shell commands run in an OS sandbox that can only write inside your project. A checkpoint is saved before each request changes anything, so `/restore` can undo it.
- **Familiar.** If you know Gemini CLI or Claude Code, you already know it: `@file`, `!shell`, slash commands, MCP servers, plan mode, memory, custom commands.
- **Nothing to install.** A single Node.js program, no `npm install`.
- **Builds whole projects (experimental).** `/build` turns a request into a brief, an architecture, contracts and small tasks. For each task one model writes the tests and another the code, under hard time and run budgets. See [Build mode](#build-mode-experimental).

## Quick start

**1. Get the CLI** (Node.js 20 or newer)

```sh
git clone <this repository> argali
cd argali
npm link          # adds the `argali` command; installs nothing else
```

**2. Pick models for your hardware**

```sh
argali --setup    # detects your GPU, recommends models, downloads and tests them, saves the choice
```

Or pull one yourself, for example `ollama pull gemma4:e4b`.

**3. Run it in your project**

```sh
cd ~/code/my-project
argali -m gemma4:e4b
```

**Ollama on another machine?** Use the same variable as the `ollama` CLI:

```sh
export OLLAMA_HOST=my-gpu-box:11434
```

To make the server and model permanent, put them in `~/.argali/settings.json`:

```json
{ "ollama": { "baseUrl": "http://my-gpu-box:11434", "model": "gemma4:e4b" } }
```

## Cheat sheet

| Type this | To |
|---|---|
| `fix the failing test` | Ask for anything |
| `explain @src/server.js` | Attach a file, a folder (`@src/`) or an image (vision models) |
| `!git status` | Run a shell command yourself; its output goes with your next message |
| `/plan` | Switch to read-only planning: the agent investigates and proposes, changes nothing |
| `/build <what to build>` | Plan and build a whole project task by task (`/build status`, `/build resume`) |
| `/init` | Create an `ARGALI.md` describing your project for future sessions |
| `/restore` | Undo the last request's file changes |
| `/model` · `/models` · `/ps` | Switch model · list models · show GPU memory use |
| `/compress` | Summarize the conversation to free up context |
| `/memory add <fact>` | Remember a preference in every session |
| `/chat save <name>` | Save the conversation; `/chat resume <name>` brings it back |
| `/help` | All commands |

<kbd>Tab</kbd> completes commands and paths. End a line with `\` to keep typing on the next line. <kbd>Ctrl</kbd>+<kbd>C</kbd> stops the current request; press it twice to quit.

## Scripts and CI

```sh
argali "summarize what this project does"              # one request, then exit
git diff | argali -p "review this diff"                # piped input is attached
argali -p "list the TODOs" -o json | jq -r .response   # JSON output
argali -p "run the tests and fix failures" \
  --approval-mode auto-edit --allow-command "npm test"       # unattended, but limited
```

Without a terminal, any action that needs approval is denied unless you allow it in advance: `--approval-mode auto-edit` for file edits, and `--allow-command` for exact command prefixes. There is deliberately no "allow everything" switch.

## Features

<table>
<tr><td valign="top" width="50%">

**Coding**
- Read, search, edit and create files
- Run tests and builds (sandboxed)
- Task lists for multi-step work
- Plan mode for review before changes
- Custom slash commands (`.toml`)

</td><td valign="top">

**Reliability with local models**
- Native, JSON, fenced and `<tool_call>` calls
- Text protocol for models without tools
- Loop guard and tool budget
- Context compaction and `/compress`
- Nudges a model that stops mid-task

</td></tr>
<tr><td valign="top">

**Safety**
- Diff and approval for every change
- macOS Seatbelt / Linux bubblewrap sandbox
- Checkpoints and `/restore`
- Untrusted repositories can't start programs

</td><td valign="top">

**Integrations**
- MCP servers (stdio and HTTP)
- Web search and fetch
- `ARGALI.md` / `AGENTS.md` project instructions
- JSON and streaming JSON output

</td></tr>
</table>

## Choosing a model

The agent reads each model's capabilities (tool calling, thinking, vision, context size) from your Ollama server and adapts to them. `argali --setup` measures what matters on your own server, including whether the server caches prompts for a model: the agent sends the conversation again on every step, so a model without a prompt cache can be several times slower.

We ran 16 local models as the coder of `/build` on a Kotlin Android app (one 11 GB GPU). Each got the same tasks against locked tests and was judged independently, including UI tests on an emulator. Results and logs are in [research/](research/).

| Model | Board model | Minimax AI | Compose screen | Notes |
|---|---|---|---|---|
| `gemma4:12b` | – | 1/2 | **2/2** | The first local model to pass the UI task, both runs. **Recommended coder** |
| `gemma4:e4b` | pass | **3/3** | 0/3 | Fastest, best at logic. **Recommended fallback** |
| `ornith:9b-q8_0` | – | 0/2 | 1/2 | Passed the UI task once |
| `ornith-1.5:9b` | pass | 1/3 | 0/3 | UI checks 4/5 twice |
| `qwen3.5:9b`, `bonsai-2:27b` | – | 1/2, 0/2 | 0/2 | bonsai-2 came within one test of the minimax twice |
| `nemotron-3.5-bolt:e4b`, `qwen2.5-coder:14b`, `qwen3:8b`, `ministral-3:8b`, `mimo-v2.6:9b` | pass | fail | fail | Single runs in the first matrix |
| `olmo-3:7b` (instruct and think), `mistral-nemo:12b`, `glm4:9b`, `deepseek-coder-v2:16b-lite` | fail | fail | fail | |

Size did not predict results: the 27B and 16B models did worse than 7–12B ones.

The context window matters as much as model size. The default is 16k tokens, capped at the model's maximum. Raise it with `--num-ctx` if your GPU has room.

## Build mode (experimental)

```text
> /build a tic-tac-toe app for Android with an unbeatable computer player
```

`/build` works in phases, and you approve each one. Progress is saved in `.argali/build/`; `/build resume` continues after a stop.

- **Intake.** A few questions about the request.
- **Brief.** Features and acceptance criteria.
- **Architecture.** Modules and stack. A project template is used where one fits; Android with Jetpack Compose is included.
- **Contracts.** The interface of every module, with examples.
- **Review.**
- **Tasks.** Each task ends with tests passing.

For every task:

- **Tests first.** A second model writes the tests, which are checked against the contract and then locked.
- **Code.** The coder may change only the task's files and new helper files. Build configuration and other tasks' code are refused.
- **Guards.** Every task and attempt has a hard budget (model runs and minutes), and a watchdog ends an attempt that hangs. The same failure twice switches to the fallback model. When the code and a test disagree, a reviewer decides which one is wrong.
- **Fixes without a model.** Missing test imports and unresolvable imports are repaired deterministically.

Choose the roles in settings (`build.models`: planner, coder, critic, fallback, testAuthor; see [docs/configuration.md](docs/configuration.md)).

**With small local models, start with an MVP:** set `"build": { "tests": false }`. Each step then only has to build. Install the app, look at it, and improve it with ordinary requests to the agent. Add tests where the logic matters. In our [E06 run](research/e06-mvp-2026-12-12/README.md) this produced a working Android app on the emulator in an evening, after tests-first builds had stalled for days on the test author's mistakes. `"testsFirst": false` is a middle way: code first, then tests written against it.

## Configuration

Settings are read from `~/.argali/settings.json` (yours) and `.argali/settings.json` (per project). Command-line flags override both.

- **[docs/configuration.md](docs/configuration.md):** all settings, MCP servers, web search, custom commands, trust
- **[examples/commands](examples/commands):** ready-to-use custom commands (`/review`, `/git:commit`, `/explain`, `/test`)
- **[docs/architecture.md](docs/architecture.md):** how the agent works and which model failures it handles
- **[SECURITY.md](SECURITY.md):** the safety model and its limits

## Development

```sh
npm test                                  # offline test suite, no Ollama needed
npm run bench -- --models qwen3:8b        # live benchmark against your server
node bench/build-matrix/run.js --models gemma4:e4b   # build-mode model matrix (see bench/build-matrix)
```

See [CONTRIBUTING.md](CONTRIBUTING.md). The project has no runtime dependencies and intends to keep it that way.

## Acknowledgements

The interactive commands and formats (tools, slash commands, the custom command format, checkpoints and MCP configuration) follow [Gemini CLI](https://github.com/google-gemini/gemini-cli) by Google (Apache 2.0), so its custom commands work here unchanged. The code is an independent implementation. Build mode, the guards for small models, the sandbox and the setup wizard are this project's own. argali is not affiliated with Google or Ollama.

## License

[Apache 2.0](LICENSE)
