# Build-mode model matrix 2026-12-12T00:56:37.067Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 1 att, 2.6 min | **FAIL** does not compile, 5 att, 10.5 min | 1/2 |
| ornith-1.5:9b | **FAIL** does not compile, 2 att, 12.0 min | **FAIL** 38/38 UI 0/0, 3 att, 10.7 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 1 | 4 | 28021 | 3814 | 32 | 70 | 3 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 5 | 50 | 415297 | 25925 | 105 | 463 | 42 | 0 | 2 | 0 |  |
| ornith-1.5:9b | T3 | 2 | 70 | 685860 | 15644 | 218 | 392 | 68 | 0 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 3 | 80 | 717677 | 13901 | 230 | 343 | 76 | 4 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
