# Build-mode model matrix 2026-12-11T19:11:09.209Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **FAIL** 30/33, 3 att, 6.6 min | **FAIL** does not compile, 3 att, 6.0 min | 0/2 |
| ornith-1.5:9b | **PASS** 33/33, 1 att, 2.6 min | **FAIL** 38/38 UI 3/5, 1 att, 4.9 min | 1/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 3 | 18 | 162702 | 12836 | 79 | 256 | 13 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 3 | 23 | 183583 | 13291 | 73 | 241 | 18 | 0 | 1 | 0 |  |
| ornith-1.5:9b | T3 | 1 | 7 | 53760 | 2873 | 39 | 71 | 6 | 0 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 1 | 35 | 306656 | 5759 | 97 | 142 | 37 | 0 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| read_file | 68110 | 47% |
| run_command | 60702 | 42% |
| read_many_files | 11766 | 8% |
| edit_file | 3099 | 2% |
| write_file | 720 | 0% |
| list_files | 365 | 0% |

Stale tool output removed from prompts: 18820 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
