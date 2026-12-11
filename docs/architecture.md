# Architecture

argali is a single sequential agent loop: model → tool calls → results → model. The interesting part is not the loop itself but everything around it that keeps 4-14B local models on track. This document describes the modules and the failure modes each one handles.

## Modules

| Module | Responsibility |
|---|---|
| `bin/argali.js` | Entry point |
| `src/cli.js` | Flags, settings resolution, model selection and capabilities, approvals, the REPL, headless output |
| `src/slash-commands.js` | Built-in `/commands` |
| `src/config.js` | Layered settings, trusted folders, the command allowlist |
| `src/ollama-client.js` | Streaming `/api/chat` client, `/api/show` capabilities, `/api/ps`, `/api/tags` |
| `src/agent.js` | The loop: history, tool execution, loop guard, budgets, compaction, `/compress`, text tool protocol |
| `src/text-tool-calls.js` | Parses tool calls that models write as text |
| `src/stream-filter.js` | Streams answers live while holding back anything that could be protocol text |
| `src/tools.js` | Built-in file and shell tools; the registry that extra tools plug into |
| `src/web-tools.js`, `src/memory.js` | `web_search`, `web_fetch`, `save_memory`, `write_todos` |
| `src/mcp-client.js` | Dependency-free MCP client (stdio and Streamable HTTP) |
| `src/sandbox.js` | Seatbelt (macOS) / bubblewrap (Linux) execution |
| `src/checkpoints.js` | Shadow-git snapshots for `/restore` |
| `src/custom-commands.js`, `src/at-references.js` | Input expansion: TOML commands, `@path` attachments |
| `src/markdown.js`, `src/ui.js`, `src/diff.js` | Terminal rendering |
| `bench/` | Live reliability benchmark against a real Ollama server |

## Failure modes of local models, and the handling

**Tool calls in the wrong channel.** Models emit calls natively, as bare JSON, inside code fences, inside `<tool_call>` blocks, or as JSON after a sentence of prose. `text-tool-calls.js` accepts complete calls that name a registered tool. A malformed call that clearly names a tool goes back to the model as a tool error and is never executed. JSON that follows prose is hidden and the model is asked to call the tool properly. In none of these cases does the user see protocol text, because `StreamFilter` buffers output that could be the start of a call.

**Calls streamed one per frame.** Ollama sends each tool call in its own NDJSON frame for some models. The client accumulates them; keeping only the last frame used to drop calls silently.

**Templates that hide calls.** Several chat templates (qwen2.5-coder, qwen3, mistral-nemo) render `if .Content … else if .ToolCalls`, so an assistant message with both text and calls loses the calls on the next turn. Tool-call messages are therefore stored with empty content.

**No native tool support.** When `/api/show` says a model lacks the `tools` capability, the tools are described in the system prompt, calls are expected as `<tool_call>{…}</tool_call>`, and results come back as user messages, because templates without tool support often drop `role: tool`.

**Loops.** Identical calls are refused after 3 repeats and stop the run at 5. Counters reset after a successful edit, so re-running tests stays allowed. When the tool budget or the loop guard ends a run, the model is asked for a tool-free summary instead of the run crashing.

**Context overflow.** Ollama silently drops the start of an oversized prompt. The agent estimates tokens and calibrates the estimate from the real `prompt_eval_count`. Near 70% of `num_ctx` it trims in order: old tool output and large file arguments, then the current request's older tool output, then earlier turns condensed to user messages, then the oldest turns. A single huge tool result is capped on arrival. `/compress` replaces the history with a model-written summary.

**Claims without evidence.** The system prompt requires reading before answering about files and verifying with commands. The benchmark judges results by inspecting files and command output, never by the model's own report.

## Safety model

- **Paths:** every file tool resolves paths inside the workspace and rejects symlink escapes.
- **Approvals:** edits show a unified diff. Shell commands, web requests, memory writes and untrusted MCP tools ask first. Session-wide "always" answers are scoped to one command, host or tool. There is no global auto-approve mode.
- **Sandbox:** shell commands see a read-only filesystem except the workspace and a private HOME/TMPDIR. On Linux, bubblewrap also hides the real home folder and can remove network access (`--no-network`). If no sandbox works, `run_command` is not offered at all.
- **Trust:** project settings cannot start MCP servers or allowlist commands until the user runs `/trust`.
- **Checkpoints:** before the first approved change of a request, the workspace is committed to a separate git repository under `~/.argali/history/`. `/restore` puts files and the conversation back.

## Testing

`npm test` runs the deterministic suite with stubbed Ollama responses, a fixture MCP server and temporary workspaces. `npm run bench` runs the live scenarios (`bench/scenarios.js`) against real models and records results under `bench-runs/`.
