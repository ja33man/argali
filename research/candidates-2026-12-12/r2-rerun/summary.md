# Build-mode model matrix 2026-12-12T10:00:57.377Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T4 | Passed |
|---|---|---|
| gemma4:12b | **PASS** 38/38 UI 5/5, 1 att, 3.7 min | 1/1 |
| bonsai-2:27b | **FAIL** does not compile, 2 att, 10.9 min | 0/1 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:12b | T4 | 1 | 8 | 53567 | 2666 | 81 | 82 | 7 | 0 | 0 | 0 |  |
| bonsai-2:27b | T4 | 2 | 22 | 181791 | 2199 | 466 | 88 | 45 | 0 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| read_file | 69842 | 91% |
| run_command | 6218 | 8% |
| write_file | 180 | 0% |
| edit_file | 91 | 0% |
| list_files | 81 | 0% |

Stale tool output removed from prompts: 18194 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass); HARNESS-ERROR = the emulator failed (boot or install), not the model: rerun the pair.
