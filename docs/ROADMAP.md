# Roadmap

Where argali stands, the principles that proved themselves, and what comes next. Read this before starting work, and update it when something here changes: a milestone reached, a direction dropped, a new open problem.

## Goal

A coding agent for the terminal that stays reliable with small local models (7–14B on one consumer GPU, served by Ollama). It has two parts:

- **The interactive agent.** You ask in plain language; it reads code, proposes edits for approval, runs commands in a sandbox, and iterates.
- **`/build` (experimental).** It turns a request into a brief, an architecture, contracts and small tasks, then builds them one by one. For each task one model writes the tests and another writes the code, under hard budgets.

Non-goals:

- cloud providers;
- npm dependencies;
- a mode that allows everything without approval.

## Where it stands (December 2026)

| Area | State |
|---|---|
| Interactive agent | Usable. Tools, `@file`, `!shell`, slash and custom commands, plan mode, memory, checkpoints with `/restore`, MCP, headless JSON. Sandbox on macOS (Seatbelt) and Linux (bubblewrap). |
| Reliability with small models | Handled: malformed and text-written tool calls, models that never call tools (reminder, then text protocol), loops, overflowing context, stale tool output (pruned), long command output (condensed). |
| `/build` logic | Terminates by construction: task and attempt budgets, a watchdog, the same failure twice ends the attempts, scope rules, no silent bugs. 201 offline tests; CI green. |
| `/build` results | Simple logic tasks: most models pass. Hard logic (minimax): about half the attempts of the best models. Compose UI: no local model has passed. No full project (E06) has been built end to end yet. |
| Model choice | Measured, see [research](../research/). Best on an 11 GB GPU: `gemma4:e4b` as coder, `ornith-1.5:9b` as fallback. Size does not predict results. |
| Platforms | macOS and Linux. Windows has no sandbox yet, so shell commands are disabled there. |

## Principles that proved themselves

1. **Deterministic code before a model.** Whatever can be decided by rules is decided by rules: import fixes, cutting test cases that use a later task's code, condensing logs, pruning stale context, ownership of compile errors. Small models are unreliable at repair edits; code is not.
2. **Every model loop is bounded.** Each repeat spends from a budget (runs and minutes). Nothing waits on a model without a timeout and a watchdog. A new feature that calls a model must say what bounds it.
3. **Separate roles, locked tests.**
   - The test author writes the tests, and they are locked for the coder.
   - The coder may change only its task's files and new helper files.
   - Disagreements go to an arbiter, and a disputed test case is corrected once, then deleted.
   - When a role cannot fix something, the error is routed to the role that can.
4. **Find the cause, do not tune for one case.** Fixes must work for any language and any task. Each fix gets a regression test that names the failure it prevents.
5. **Measure, and report honestly.**
   - The benchmark judges independently: test files are restored, tests are rerun, and the UI test runs on a fresh emulator.
   - A manual fix never counts as a model pass.
   - Harness failures are kept separate from model failures.
   - Inconclusive results are written down as inconclusive.
   - Discarded runs are kept and explained.
6. **The repository is public.** No private hosts, IPs, user names, home paths or e-mails in tracked files. Run `scripts/check-private.sh` before every push.

## In progress

- **A/B at temperature 0, three rounds** (`bench-runs/ab2-2026-12-11/`, not tracked). It compares commit c6385eb with c4467aa, which adds pruning, file-type pitfalls and condensed output. When it finishes:
  - write the result to `research/` next to [the first, inconclusive A/B](../research/ab-2026-12-11-pruning-pitfalls/README.md);
  - then remove the temporary worktrees `argali-baseline` and `argali-after` with `git worktree remove`.
- **UI judge hardening.** Right after a cold boot the emulator can show an "app isn't responding" dialog. Before the UI test, the judge should disable animations, close system dialogs and let the system settle.

## Next, in order

1. **E06 end to end.** A Kotlin/Compose tic-tac-toe app, built by `/build` from the stored plan with gemma4 as coder, then installed on a real phone and checked there. Each stop so far exposed a coordination gap between test author and coder, and each was fixed in general form. Continue with `/build resume` and fix the next gap the same way.
2. **The Compose UI task.** Target: at least one local model passes T4, the hidden UI test included. Levers:
   - file-type pitfalls, which already helped: one model went from 0/5 to 3/5 UI tests;
   - clean context;
   - possibly a screen-specific contract example.
3. **A second stack.** Build a small Python project (for example a CLI with persistent storage) with `/build`, to show the logic is not fitted to Kotlin. Add its fixture to `bench/build-matrix`.
4. **Learned pitfalls across builds.** Recurring compile errors are already collected within a build (`.argali/build/gotchas.json`). Promote ones that recur across builds into the template's `GOTCHAS.md`, with review.
5. **Repeat the model matrix** after items 1–3, with the same fixture and harness, so the research shows the change over time.

## Open problems and ideas (not scheduled)

- **Tools for MCP-heavy setups.** Today the 8 built-in tools take about 1,100 tokens. With many MCP tools, load short descriptions first and full schemas on demand.
- **Programmable permissions.** Policies over commands, for example: deny network egress from scripts unless the task is a deploy; inspect a script's contents before running it.
- **A Windows sandbox.**
- **Routing priced per context rebuild.** Switching models on one GPU costs a model load plus a prompt rebuild. `--setup` measures prompt-cache support; the role choice could weigh load time as well.
- **Prompt processing is the main cost** (often half of an attempt). Next levers: smaller task prompts, and per-step pruning tuned per model (models without a prompt cache can prune every step at no extra cost).

## How to work on it

- `npm test` runs offline in about a minute. Every change keeps it green and adds a test for what it fixes.
- `node bench/build-matrix/run.js --models reference` checks the fixture and the judge. A real run needs `OLLAMA_HOST`, the benchmark AVD for UI tasks, and hours.
- Results worth keeping go to `research/<name>/` with a README: the question, setup, results, what can and cannot be concluded, and discarded runs.
- [AGENTS.md](../AGENTS.md) explains the architecture and the invariants learned from real models.
