# Build-mode model matrix

Compares local models as the **coder** of `/build` on one real project. Every
model implements the same task from the same starting point against the same
locked tests, through the real build orchestrator. The harness then judges
the result itself; models never grade their own work.

## Project: E06 tic-tac-toe (Kotlin, Jetpack Compose)

`fixtures/e06-tictactoe/` holds the project as `/build` planned it: brief,
architecture, contracts and a four-task plan, plus the code and tests of the
earlier tasks.

| Task | What the coder writes | Judged by |
|---|---|---|
| T1 | `Player`, `Position`, `Board` | `BoardTest` (14 cases) and the rest of the suite |
| T3 | `MinimaxAI` (unbeatable, fixed tie-break order) | `MinimaxAITest` (8 cases, one exhaustive: X never wins against it) |
| T4 | `statusText`, the Compose screen, `MainActivity` | `StatusTest` (5 cases) and `assembleDebug`; then a hidden Compose UI test (5 cases) on a freshly wiped emulator |

T2 is not measured: it is small, and the T3 and T4 starting points need its code.

Origin of the fixture files:

- The T1–T3 code and tests were written by models during an E06 run of `/build`.
  The contracts were corrected by hand where they contradicted themselves.
- `StatusTest.kt`, the UI test (`acceptance/`) and `reference/T4/` were written
  by hand. The test author model had left `StatusTest.kt` empty, a CLI bug that
  is now caught: an empty test file is never locked.
- `--models reference` runs the known-good code through the same judge, to check
  the fixture and the judge before measuring models.

## Starting point of a run

For task *k*, the tasks before *k* are done (their code is present). The tests
of *k* are present and locked, and *k*'s code is absent. Later tasks are removed.

The orchestrator runs with these settings:

- `frozenTests`: tests are never disputed or rewritten;
- no fallback model;
- no task review;
- thinking off;
- `num_ctx` 16384.

The coder runs in the normal sandbox, and its shell commands are limited to the stack's allowlist.

## Guard rails

- Each model × task pair runs once, in its own process, with a hard kill at the task budget plus 5 minutes.
- Inside that process, the CLI's own limits apply:
  - the task budget (12 model runs, `--task-minutes`);
  - the attempt limit (`--attempt-minutes`), with a watchdog that ends an attempt even if a request ignores the abort.
- The whole matrix has a time cap (`--total-hours`). Pairs past the cap are recorded as `SKIPPED`.
- `results.json` is saved after every pair. Rerunning with the same `--out` resumes.
- Gradle and Kotlin daemons started with the benchmark's Gradle home are killed between runs.
- The emulator boots once with wiped data; animations are turned off and a clean snapshot is saved. Every UI check restores that snapshot, so each starts from the same clean device without a cold boot. It is stopped when the matrix ends.
  The run never uses a connected phone: `ANDROID_SERIAL` is removed from the coder's environment.

## Judge

1. The test files are restored to the fixture's text if they were changed. A run that changed them is `TESTS-MODIFIED` and never a pass.
2. `./gradlew testDebugUnitTest assembleDebug` runs outside the coder's sandbox, and the JUnit XML results are counted.
3. For T4 with green unit tests, the hidden UI test is added and `connectedDebugAndroidTest` runs on a fresh emulator.

A run is `PASS` when all three hold:

- the orchestrator marked the task done;
- every test passed with the original test files;
- for T4, every UI test passed.

## Running

```sh
# Android SDK with an x86_64/arm64 system image; one AVD reserved for the benchmark
avdmanager create avd -n ollamacli_bench -k "system-images;android-37.0;google_apis_playstore;x86_64" -d pixel_5

OLLAMA_HOST=http://your-ollama-host:11434 node bench/build-matrix/run.js --models reference
OLLAMA_HOST=http://your-ollama-host:11434 node bench/build-matrix/run.js \
  --models qwen3:8b,qwen2.5-coder:14b --tasks T1,T3,T4 --task-minutes 15 --total-hours 7
```

Options:

- `--headless` hides the emulator window.
- `--out DIR` sets the output folder; the default is `bench-runs/build-matrix-<time>/`.
- `--sandbox-home DIR` lets comparisons with separate output folders share the same local Gradle cache. Run those comparisons sequentially.
- `--prune-stale-min-chars N` sets the minimum savings before stale tool results are removed. The default uses the agent's build-mode threshold. Use a new output folder when changing it, temperature, or context size.

The output folder contains:

- `summary.md` and `results.json`;
- for every run, under `runs/<model>-<task>/`:
  - the CLI and judge logs;
  - the build log and decisions;
  - the code the model wrote.

Host names and the home folder are redacted from the logs.
