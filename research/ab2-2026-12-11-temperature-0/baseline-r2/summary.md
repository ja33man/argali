# Build-mode model matrix 2026-12-11T23:48:15.073Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 1 att, 3.2 min | **FAIL** 38/38 UI 3/5, 2 att, 2.7 min | 1/2 |
| ornith-1.5:9b | **PASS** 33/33, 1 att, 2.8 min | **FAIL** 38/38 UI 4/5, 3 att, 11.9 min | 1/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 1 | 6 | 55615 | 6501 | 24 | 112 | 4 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 2 | 20 | 151979 | 4680 | 38 | 81 | 18 | 0 | 1 | 0 |  |
| ornith-1.5:9b | T3 | 1 | 14 | 111708 | 2509 | 49 | 61 | 13 | 0 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 3 | 98 | 939714 | 12758 | 278 | 316 | 103 | 3 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
