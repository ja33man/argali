# Security

## Model

argali assumes the **model output is untrusted**: it can be wrong, and file contents or web pages it reads can contain prompt injections. The defenses:

| Risk | Defense |
|---|---|
| Model edits the wrong files | Paths are confined to the workspace (symlink escapes included); every change shows a diff and needs approval |
| Model runs a harmful command | Approval for every command (or exact-prefix allowlist); commands run in Seatbelt / bubblewrap with writes limited to the workspace and a private HOME/TMPDIR |
| Command reads secrets in your home folder | Linux bubblewrap hides the real home folder; macOS Seatbelt currently blocks writes only (see limitations) |
| Data exfiltration over the network | `web_fetch` / `web_search` ask per host; `--no-network` cuts shell network access on Linux |
| Malicious repository settings | Project `mcpServers` and `tools.allowedCommands` are ignored until you `/trust` the folder |
| Bad edit | Checkpoints before each request's first change; `/restore` |

## Known limitations

- On macOS the sandbox does not yet hide your home folder from reads, and `--no-network` is not available.
- MCP servers are ordinary programs started with your permissions; they are not sandboxed.
- There is no sandbox on Windows; `run_command` is disabled there.

## Reporting a vulnerability

Please report security issues privately through the repository's GitHub security advisories ("Report a vulnerability"), not in public issues.
