# Build-mode model matrix 2026-12-11T20:16:41.658Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **FAIL** does not compile, 2 att, 3.1 min | **FAIL** does not compile, 3 att, 6.8 min | 0/2 |
| ornith-1.5:9b | **FAIL** does not compile, 3 att, 15.8 min | **FAIL** does not compile, 3 att, 13.0 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 2 | 10 | 86302 | 4067 | 54 | 83 | 8 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 3 | 34 | 279516 | 16928 | 70 | 297 | 30 | 1 | 0 | 0 |  |
| ornith-1.5:9b | T3 | 3 | 104 | 1043391 | 20123 | 335 | 507 | 106 | 2 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 3 | 83 | 771438 | 17030 | 270 | 438 | 84 | 5 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| run_command | 163749 | 50% |
| read_file | 126744 | 39% |
| read_many_files | 23164 | 7% |
| edit_file | 8764 | 3% |
| write_file | 2519 | 1% |
| list_files | 703 | 0% |

Stale tool output removed from prompts: 78794 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
