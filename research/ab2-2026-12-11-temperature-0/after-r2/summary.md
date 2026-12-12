# Build-mode model matrix 2026-12-12T00:18:29.079Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 1 att, 4.0 min | **FAIL** does not compile, 3 att, 6.1 min | 1/2 |
| ornith-1.5:9b | **PASS** 33/33, 3 att, 13.0 min | **FAIL** 38/38 UI 2/5, 1 att, 4.4 min | 1/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 1 | 4 | 25107 | 9668 | 23 | 166 | 2 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 3 | 45 | 376625 | 13477 | 84 | 236 | 39 | 2 | 1 | 0 |  |
| ornith-1.5:9b | T3 | 3 | 58 | 532278 | 18937 | 188 | 477 | 56 | 4 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 1 | 25 | 206766 | 5726 | 81 | 141 | 31 | 1 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| run_command | 99109 | 61% |
| read_file | 44985 | 28% |
| read_many_files | 11522 | 7% |
| edit_file | 4785 | 3% |
| write_file | 2063 | 1% |
| list_files | 398 | 0% |

Stale tool output removed from prompts: 45748 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
