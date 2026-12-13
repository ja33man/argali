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
| `/build` results | **E06 runs on the emulator** ([research](../research/e06-mvp-2026-12-12/README.md)). In MVP mode (`build.tests: false`) all four tasks were built in 11.7 min. The board and the AI were then fixed with argali's normal agent mode. Tests-first builds stalled on the test author for days. Benchmarks: hard logic (minimax) gemma4:e4b 3/3; Compose UI gemma4:12b 2/2. |
| Model choice | Measured, see [research](../research/). Best on an 11 GB GPU: `gemma4:12b` as coder (passes the UI task), `gemma4:e4b` as fallback (fast, best at logic). Size does not predict results. |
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

## Lessons learned (December 2026)

1. **With small local models, get a working version first, then add tests.** We spent about a week on a tests-first `/build`. With 7–12B models, writing correct tests turned out to be harder than writing the code. Most stops in E06 were broken tests, not bad code:
   - tests that do not compile;
   - fake copies of classes inside a test;
   - tests that depend on a later task;
   - a wrong expectation.

   Each stop was fixed with a general rule, but the app still did not exist. `build.tests: false` (MVP) now builds the code with only "it builds" as the check. Install and look at it, then improve it like a normal project. Tests-first remains available for when it pays off.
2. **A deterministic fix beats a model fix.** These worked reliably as plain code:
   - import fixes;
   - adding `!!` in Kotlin tests;
   - cutting test cases or fake classes by brackets;
   - condensing logs;
   - pruning stale context;
   - deciding whose error a compile error is.

   Asking a small model to "delete test X" or "fix this line" often failed.
3. **A small reviewer can make things worse.** An arbiter ruled a correct test (the contract's own example) wrong, and the author then changed the test to match the buggy code. Contract examples are now authoritative, and a ruling that names none of the failing tests is ignored.
4. **The benchmark must measure the whole pipeline.** The model matrix judged coders against fixed, verified tests. A model that passed there (gemma4) still stalled in a real build, because the real build also depends on the test author and the arbiter.
5. **Budgets and watchdogs work. Expect the environment to fail too.** Nothing looped forever, but these things happened and are now handled:
   - the Mac went to sleep;
   - the Ollama server rebooted;
   - an emulator snapshot restored with services not ready;
   - Gradle daemons kept output pipes open;
   - a model wrote markdown into a file name.
6. **Target one device explicitly.** `./gradlew installDebug` and `connectedAndroidTest` act on every attached device, including the user's phone and other emulators. Use `adb -s` / `ANDROID_SERIAL` with `adb install` and `am instrument`.
7. **Lower randomness.** At the models' default temperature (about 0.7–1.0) the same model passes a task in one run and fails it in the next. Builds now use 0.2, and benchmarks use 0.
8. **Time-box the agent's own fixing.** Fixing one more edge case at a time can go on forever. Each fix was reasonable, but the goal (an app on the phone) moved no closer. Deliver the working product first, then harden.

## In progress

- **E06 on the real phone.** The app works on the emulator: visible grid, Exit button, and an AI that blocks. Install it on the test phone with `adb -s <serial> install` and check it there.
- **CLI weaknesses found while finishing E06** (fix next, each with a test):
  - **Empty answers from thinking models in agent mode.** gemma4:12b returned empty text with thinking on. Retry once with thinking off, and default coders to thinking off as `/build` already does.
  - **Stopping on an announced next step.** The model ended its turn with "remaining: implement the fix" or "I need to move …". Continue it, with a bound, when the answer announces work or the model's own todo list still has open items.
  - **APK signature mismatch.** Installing over an app signed with a different debug key fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. Explain it and suggest uninstalling (never do that silently on a user's device).
- **Done: MVP mode, code-first mode and a separate test author** (`build.tests`, `build.testsFirst`, `build.models.testAuthor`), and the guards listed in [the E06 research](../research/e06-mvp-2026-12-12/README.md).
- **Done: six more candidate models** ([research](../research/candidates-2026-12-12/README.md)). gemma4:12b passed the Compose UI task in both runs.
- **Done: A/B at temperature 0** ([research](../research/ab2-2026-12-11-temperature-0/README.md)). Pruning, pitfalls and condensed output cut prompt tokens by 16% with the same pass rate.
- **Done: UI judge hardening and model cleanup on the server.**

## Next, in order

1. **Make MVP-then-improve the default flow of `/build`.**
   - Build with `build.tests: false`, install on an emulator, and take a screenshot.
   - Then take improvement requests one at a time, each a small agent run checked by build plus install.
   - Add tests only where logic matters, preferably verified ones. The minimax tests were what made the E06 AI correct.
2. **E06 end to end with tests.** A Kotlin/Compose tic-tac-toe app, built by `/build` from the stored plan with gemma4 as coder, then installed on a real phone and checked there. Each stop so far exposed a coordination gap between test author and coder, and each was fixed in general form. Continue with `/build resume` and fix the next gap the same way.
3. **The Compose UI task.** Reached with gemma4:12b (2/2). Next: make it reliable across models and runs. Levers:
   - file-type pitfalls, which already helped: one model went from 0/5 to 3/5 UI tests;
   - clean context;
   - possibly a screen-specific contract example.
4. **Contract-level dark mode for E06 (open question).** If the app should follow the phone's dark theme, it must be a contract requirement (`isSystemInDarkTheme()` with `darkColorScheme()`), checked like any other, not a harness tweak.
5. **A second stack.** Build a small Python project (for example a CLI with persistent storage) with `/build`, to show the logic is not fitted to Kotlin. Add its fixture to `bench/build-matrix`.
6. **Learned pitfalls across builds.** Recurring compile errors are already collected within a build (`.argali/build/gotchas.json`). Promote ones that recur across builds into the template's `GOTCHAS.md`, with review.
7. **Repeat the model matrix** after items 1–5, with the same fixture and harness, so the research shows the change over time.

## Open problems and ideas (not scheduled)

- **Separate budgets for test author and coder.** In E06, T2 the test author's broken tests used 5 of the task's 12 model runs, which left the coder 4. Options: a sub-budget per role (stop with "tests could not be written" when the author's runs are used up), or not charging deterministic routing. Decide with data from more builds.
- **Pruning every step for models without a prompt cache.** gemma4:12b spent 77% of an attempt processing prompts (about 540 tokens/s; the server does not seem to cache its prompt). For such models every step reprocesses the whole prompt anyway, so pruning costs nothing extra and should run on every step. `--setup` already measures prompt caching.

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
