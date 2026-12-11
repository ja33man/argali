# Build-mode model matrix 2026-12-11T19:37:31.106Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| gemma4:e4b | **PASS** 33/33, 1 att, 1.9 min | **FAIL** does not compile, 4 att, 7.8 min | 1/2 |
| ornith-1.5:9b | **FAIL** 32/33, 2 att, 10.1 min | **FAIL** does not compile, 3 att, 17.3 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma4:e4b | T3 | 1 | 3 | 19488 | 2165 | 21 | 43 | 2 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 4 | 29 | 225261 | 20558 | 68 | 354 | 25 | 1 | 1 | 0 |  |
| ornith-1.5:9b | T3 | 2 | 44 | 384779 | 12973 | 150 | 323 | 43 | 6 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 3 | 110 | 1074187 | 22045 | 378 | 555 | 112 | 11 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
