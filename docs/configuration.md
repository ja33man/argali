# Configuration

## Where settings come from

From lowest to highest priority:

1. Built-in defaults
2. User settings: `~/.argali/settings.json` (`ARGALI_HOME` moves the whole `~/.argali` folder)
3. Project settings: `<workspace>/.argali/settings.json`
4. Environment: `OLLAMA_HOST` / `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_FEEDBACK_MODEL`
5. Command-line flags (`argali --help`)

Objects are merged key by key; arrays and values replace. Lines starting with `//` are allowed as comments. `/settings` prints the effective result and the files it came from.

## Reference

```jsonc
{
  "ollama": {
    "baseUrl": "http://localhost:11434",  // also "host", "host:port"; OLLAMA_HOST overrides
    "model": "qwen2.5-coder:14b",         // exact tag; never silently substituted
    "numCtx": 16384,                       // context window; capped at the model's maximum
    "think": false,                        // true/false or "low"|"medium"|"high" for thinking models
    "temperature": 0.2,                    // omit for the model's default
    "keepAlive": "10m",                    // how long Ollama keeps the model loaded
    "timeoutMs": 600000                    // per model request
  },
  "feedbackModel": "qwen2.5-coder:7b",     // optional small model that diagnoses failed commands
  "approvalMode": "default",               // "default" | "auto-edit" | "plan"
  "maxToolRounds": 40,
  "tools": {
    "allowedCommands": ["npm test", "git status"],  // auto-approved command prefixes (trusted folders only in project settings)
    "exclude": ["web_fetch"],              // tools the model never sees
    "commandTimeoutMs": 120000,
    "network": true,                       // false: shell commands get no network (Linux bubblewrap)
    "webSearch": { "provider": "auto" }    // see "Web search"
  },
  "mcpServers": {},                        // see "MCP servers"
  "checkpointing": { "enabled": true },
  "build": {                               // /build: planned multi-step builds
    "models": { "planner": "...", "coder": "...", "critic": "...", "fallback": "...", "testAuthor": "..." },  // optional per-role models; without testAuthor the fallback writes the tests
    "tests": true,                         // false: MVP, no tests; each step only has to build (stack.run_command), tests can come later
    "testsFirst": true,                    // false: the coder writes the code first, then the test author writes tests against it and the contract
    "think": { "architect": true, "critic": true, "coder": false },  // reasoning per role; coder defaults to off for thinking models
    "temperature": 0.2,                    // sampling temperature for all build roles (code and JSON want little randomness)
    "taskReview": true,                    // a reviewer checks each finished task
    "attemptTimeoutMs": 480000,            // one coding attempt
    "commandTimeoutMs": 900000,            // one build or test command
    "maxTaskRuns": 12,                     // model runs per task (coder, test author, reviewers); a task never runs more
    "taskTimeoutMs": 3600000               // wall-clock limit per task; then it is blocked (or you are asked)
  },
  "context": { "fileNames": ["ARGALI.md", "AGENTS.md"] },
  "ui": { "markdown": true, "showThinking": false, "verbose": false },
  "trustedFolders": []                     // user settings only; managed by /trust
}
```

## Approval modes

| Mode | File edits | Shell commands | Other tools that need approval |
|---|---|---|---|
| `default` | ask (with diff) | ask | ask |
| `auto-edit` | auto-approved (diff still shown) | ask | ask |
| `plan` | not offered | not offered | only read-only and web tools |

Answer `a` at a prompt to allow the same action for the rest of the session: all edits, one exact command, one web host, or one MCP tool. Commands that match `tools.allowedCommands` (exact prefix, no `;`, `&&`, `|`, redirects or `$(...)`) run without asking.

## Trusted folders

A repository can ship `.argali/settings.json`. Settings that could start programs or skip approvals (`mcpServers` and `tools.allowedCommands`) are **ignored** until you trust the folder with `/trust`. Trust is stored in your user settings and covers subfolders. A project file cannot trust itself.

## MCP servers

Any [Model Context Protocol](https://modelcontextprotocol.io) server works, either local (stdio) or remote (Streamable HTTP).

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/docs"]
    },
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "${GITHUB_TOKEN}" },
      "includeTools": ["search_issues", "get_issue"]
    },
    "internal-api": {
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${INTERNAL_TOKEN}" },
      "timeoutMs": 30000
    }
  }
}
```

| Key | Meaning |
|---|---|
| `command`, `args`, `env`, `cwd` | Start a stdio server. `${VAR}` expands from your environment, so secrets stay out of the file. |
| `url`, `headers` | Connect to a Streamable HTTP server. |
| `trust` | `true` skips approval prompts for this server's tools. |
| `includeTools` / `excludeTools` | Expose only some tools / hide some tools. |
| `timeoutMs` | Per-request timeout (default 60 s). |
| `disabled` | `true` keeps the entry but does not start it. |

Tools are named `<server>__<tool>`. Use `/mcp` to see status and tools, and `/mcp refresh` to reconnect. `--no-mcp` starts a session without them. MCP servers run as normal programs on your machine and are **not** sandboxed, so only configure servers you trust.

## Web search

`web_search` uses the first available provider when `"provider": "auto"`:

| Provider | Setup |
|---|---|
| `ollama` | `export OLLAMA_API_KEY=...` (create one at ollama.com → Settings → Keys) |
| `brave` | `export BRAVE_API_KEY=...` |
| `searxng` | `"webSearch": { "provider": "searxng", "url": "http://localhost:8888" }` (self-hosted, with `format=json` enabled) |
| `duckduckgo` | No setup. Best effort: DuckDuckGo often blocks automated requests. |

`web_fetch` needs no setup. It converts HTML to readable text and reads GitHub `blob` URLs as raw files. Both tools ask before every new host. Disable them with `"tools": { "exclude": ["web_search", "web_fetch"] }`.

## Custom commands

Put TOML files in `~/.argali/commands/` (yours, everywhere) or `<project>/.argali/commands/` (shared with the repository; these override yours). Subfolders become namespaces: `git/commit.toml` is `/git:commit`.

```toml
description = "Write a conventional commit message for the staged changes"
prompt = """
Write a concise conventional commit message for this diff. Reply with the message only.

!{git diff --staged}
"""
```

- `{{args}}`: the text typed after the command. If the prompt has no `{{args}}`, any arguments are appended.
- `!{command}`: replaced by the command's output. It runs in the sandbox and asks for approval. Inside it, `{{args}}` is shell-quoted.
- `@{path}`: replaced by the file's (or folder's) content.

`/commands` lists them and `/commands reload` picks up changes. More examples: [examples/commands](../examples/commands).

## Project instructions and memory

`ARGALI.md` (or the first existing name in `context.fileNames`) is read from the workspace and its parent folders up to the git root. `~/.argali/ARGALI.md` applies to every project and also holds memories saved with `/memory add` or the `save_memory` tool. `/memory show` prints everything that was loaded. `/init` writes a starter `ARGALI.md` for the project.

## Files the CLI writes

| Path | Content |
|---|---|
| `~/.argali/sessions/` | Saved conversations (`--no-session` disables) |
| `~/.argali/history/<hash>/` | Checkpoint snapshots (a separate git repository; your `.git` is never touched) |
| `~/.argali/input_history` | Prompt history for the up-arrow key |
| `~/.argali/ARGALI.md` | Your global instructions and memories |

Nothing is sent anywhere except to your Ollama server, plus the web and MCP tools when you approve them.
