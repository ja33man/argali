# Build-mode model matrix 2026-12-11T22:38:47.165Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 1 att, 3.7 min | **FAIL** does not compile, 4 att, 7.2 min | 1/2 |
| ornith-1.5:9b | **FAIL** 30/33, 2 att, 12.1 min | **FAIL** 38/38 UI 1/5, 2 att, 7.7 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 1 | 6 | 45401 | 5484 | 33 | 95 | 5 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 4 | 37 | 293352 | 16753 | 72 | 299 | 30 | 0 | 1 | 0 |  |
| ornith-1.5:9b | T3 | 2 | 41 | 386534 | 18385 | 141 | 463 | 41 | 3 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 2 | 44 | 374758 | 10406 | 136 | 259 | 44 | 3 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
