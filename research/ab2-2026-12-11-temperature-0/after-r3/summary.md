# Build-mode model matrix 2026-12-12T01:38:39.380Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 2 att, 10.0 min | **FAIL** 38/38 UI 0/0, 2 att, 2.1 min | 1/2 |
| ornith-1.5:9b | **FAIL** 31/33, 3 att, 18.1 min | **FAIL** 38/38 UI 4/5, 1 att, 4.5 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 2 | 22 | 183395 | 24628 | 68 | 453 | 17 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 2 | 14 | 101733 | 3701 | 23 | 65 | 12 | 0 | 0 | 0 |  |
| ornith-1.5:9b | T3 | 3 | 108 | 1040854 | 26582 | 256 | 665 | 104 | 5 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 1 | 27 | 225849 | 6053 | 78 | 149 | 33 | 2 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| run_command | 90261 | 54% |
| read_file | 44223 | 27% |
| read_many_files | 22144 | 13% |
| edit_file | 7069 | 4% |
| write_file | 1935 | 1% |
| list_files | 398 | 0% |
| glob | 145 | 0% |

Stale tool output removed from prompts: 34210 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
