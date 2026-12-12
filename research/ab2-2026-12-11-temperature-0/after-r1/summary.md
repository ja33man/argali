# Build-mode model matrix 2026-12-11T23:18:19.907Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 1 att, 3.1 min | **FAIL** does not compile, 4 att, 6.4 min | 1/2 |
| ornith-1.5:9b | **FAIL** 30/33, 2 att, 11.5 min | **FAIL** 38/38 UI 4/5, 1 att, 3.1 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 1 | 6 | 47585 | 6013 | 29 | 101 | 5 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 4 | 39 | 318167 | 13784 | 102 | 231 | 33 | 1 | 1 | 0 |  |
| ornith-1.5:9b | T3 | 2 | 72 | 700096 | 15544 | 208 | 388 | 68 | 4 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 1 | 18 | 154056 | 3460 | 62 | 85 | 18 | 0 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| run_command | 84916 | 62% |
| read_file | 31036 | 23% |
| read_many_files | 13310 | 10% |
| edit_file | 6303 | 5% |
| write_file | 1517 | 1% |
| list_files | 186 | 0% |

Stale tool output removed from prompts: 45306 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
