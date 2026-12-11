# Build-mode model matrix 2026-12-11T18:29:04.933Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 2 att, 4.7 min | **FAIL** does not compile, 2 att, 2.6 min | 1/2 |
| ornith-1.5:9b | **FAIL** does not compile, 3 att, 18.1 min | **FAIL** 38/38 UI 0/5, 2 att, 9.6 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 2 | 11 | 88071 | 7360 | 48 | 143 | 9 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 2 | 8 | 53720 | 5294 | 16 | 107 | 5 | 0 | 0 | 0 |  |
| ornith-1.5:9b | T3 | 3 | 104 | 1037590 | 25232 | 274 | 639 | 104 | 3 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 2 | 73 | 696285 | 11645 | 172 | 290 | 79 | 2 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
