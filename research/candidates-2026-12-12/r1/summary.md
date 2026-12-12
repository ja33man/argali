# Build-mode model matrix 2026-12-12T04:23:49.609Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| ornith:9b-q8_0 | **FAIL** does not compile, 2 att, 9.5 min | **PASS** 38/38 UI 5/5, 3 att, 13.5 min | 1/2 |
| olmo-3:7b-instruct | **FAIL** does not compile, 3 att, 8.9 min | **FAIL** does not compile, 3 att, 14.1 min | 0/2 |
| olmo-3:7b-think | **FAIL** does not compile, 3 att, 18.4 min | **FAIL** does not compile, 2 att, 12.5 min | 0/2 |
| gemma4:12b | **FAIL** 29/33, 3 att, 18.4 min | **PASS** 38/38 UI 5/5, 1 att, 3.2 min | 1/2 |
| bonsai-2:27b | **FAIL** 32/33, 2 att, 12.1 min | **FAIL** does not compile, 3 att, 13.8 min | 0/2 |
| qwen3.5:9b | **PASS** 33/33, 1 att, 3.4 min | **FAIL** does not compile, 3 att, 18.1 min | 1/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ornith:9b-q8_0 | T3 | 2 | 38 | 327383 | 8545 | 174 | 288 | 37 | 0 | 0 | 0 |  |
| ornith:9b-q8_0 | T4 | 3 | 79 | 728963 | 9810 | 351 | 331 | 82 | 0 | 0 | 0 |  |
| olmo-3:7b-instruct | T3 | 3 | 18 | 143933 | 10860 | 164 | 278 | 6 | 0 | 0 | 0 |  |
| olmo-3:7b-instruct | T4 | 3 | 26 | 221747 | 21108 | 187 | 552 | 13 | 0 | 0 | 0 |  |
| olmo-3:7b-think | T3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| olmo-3:7b-think | T4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| gemma4:12b | T3 | 3 | 17 | 148300 | 7379 | 174 | 238 | 17 | 0 | 0 | 0 |  |
| gemma4:12b | T4 | 1 | 8 | 53510 | 2648 | 70 | 81 | 7 | 0 | 0 | 0 |  |
| bonsai-2:27b | T3 | 2 | 34 | 306446 | 6945 | 348 | 280 | 38 | 2 | 0 | 0 |  |
| bonsai-2:27b | T4 | 3 | 32 | 265234 | 3442 | 625 | 139 | 57 | 0 | 0 | 0 |  |
| qwen3.5:9b | T3 | 1 | 10 | 77660 | 3327 | 55 | 98 | 9 | 0 | 0 | 0 |  |
| qwen3.5:9b | T4 | 3 | 91 | 851923 | 20590 | 349 | 612 | 93 | 8 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| read_file | 260587 | 50% |
| run_command | 252633 | 48% |
| write_file | 5137 | 1% |
| edit_file | 2894 | 1% |
| list_files | 243 | 0% |

Stale tool output removed from prompts: 165433 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass); HARNESS-ERROR = the emulator failed (boot or install), not the model: rerun the pair.
