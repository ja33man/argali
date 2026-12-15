# AGENTS.md

Guidance for AI coding agents (and people) working on this repository. argali itself loads this file as project instructions.

## Project

`argali`: a dependency-free terminal coding agent for local Ollama models (Node.js ≥ 20, ESM, **no npm dependencies**; keep it that way). Its goal is a coding agent that stays reliable with small local models: an interactive agent (MCP, `@file`, `!shell`, custom TOML commands compatible with Gemini CLI, plan mode, memory, checkpoints, headless JSON) and an experimental `/build` mode that plans and builds whole projects under hard budgets. The Ollama server is usually a separate LAN machine; point at it with `OLLAMA_HOST` or `~/.argali/settings.json`, never hard-code addresses.

The repository is public. Never commit private hosts, IPs, user names or home paths; run `scripts/check-private.sh` before every push (add your own host names in `PRIVATE_PATTERNS`).

**Read [docs/ROADMAP.md](docs/ROADMAP.md) first:** the current state, the principles that proved themselves, the work in progress and what comes next. Keep it up to date.

For Ollama tuning, resume from the next unchecked experiment in [docs/OLLAMA_TUNING.md](docs/OLLAMA_TUNING.md) and record the result in `research/`.

## Commands

```sh
npm test                                               # node --test test/*.test.js; stubbed Ollama, offline
node --test test/features.test.js                      # one file
node --test --test-name-pattern="MCP" test/features.test.js
node bin/argali.js -m qwen3:8b                   # interactive (needs a reachable Ollama)
node bin/argali.js -p "..." -o json </dev/null   # headless
npm run bench -- --models qwen3:8b --scenarios T05,T15 # live benchmark
```

`npm test` must keep the explicit glob: plain `node --test` also runs every `.js` file under `test/`, including `test/fixtures/mcp-echo-server.js`, which waits on stdin forever. Live CLI runs from a non-TTY shell should use `</dev/null` or `-p`. Set `ARGALI_HOME` to a temporary folder so test runs don't write to the real `~/.argali`.

## Architecture

The core is one sequential loop (`src/agent.js`): model → tool calls → results → model. `docs/architecture.md` lists the failure modes it handles. The parts that span several files:

- **Startup** (`src/cli.js`): `parseArgs` returns only the flags that were given. These are layered over `loadSettings` (`src/config.js`: defaults < user < project < env < flags). Then `/api/show` capabilities decide the tool mode (`native`, or `text` for models without `tools`), vision, and the `num_ctx` cap. The `app` object built in `main` is the shared state that `src/slash-commands.js` operates on.
- **Tools** (`src/tools.js`): built-in file and shell handlers plus a registry that accepts extra tools `{schema, handler(args, ctx), readOnly}`: web (`web-tools.js`), memory and todos (`memory.js`), and MCP (`mcp-client.js`, registered and unregistered at runtime). Plan mode filters to `isReadOnly` tools. `beforeWrite` is where checkpoints (`checkpoints.js`, shadow git under `~/.argali/history/`) are taken, after approval and before writing.
- **Approvals** are one function in `cli.js` (`askApproval`) keyed by kind: write, shell, web, mcp, memory. "Always" answers are scoped per command, host or tool, and `isCommandAllowed` implements the exact-prefix allowlist. There is intentionally no yolo mode.
- **Trust:** project settings cannot set `mcpServers` / `tools.allowedCommands` unless the folder is in the user's `trustedFolders`.
- **System prompt:** `buildSystemPrompt` is rebuilt (`app.rebuildSystemPrompt`) whenever tools, plan mode or instructions change. In text tool mode the agent appends `describeToolsAsText`.

### Invariants learned from real models

- Assistant messages carrying native tool calls are stored with **empty `content`**: qwen2.5-coder, qwen3 and mistral-nemo templates render `if .Content … else if .ToolCalls`. In text mode, calls are stored as `<tool_call>` text and results as `user` messages.
- Ollama streams one tool call per frame; the client accumulates them.
- Native `thinking` never enters history.
- `test/pty_driver.py` and approvals use the literal `Permission required: ` marker; don't put ANSI codes inside it.
- Diagnose tool-calling oddities with `ollama show <tag> --template`.

## Benchmarks

`bench/run.js` runs `bench/scenarios.js` against real models through the real agent and sandbox, and judges results independently. Output goes to `bench-runs/` (gitignored). `benchmark-results/` is archived evidence; don't overwrite it. Never count a manual fix as a model pass. Keep harness/approval failures separate from model failures.
