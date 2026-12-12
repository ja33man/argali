# Build-mode model matrix 2026-12-12T02:30:35.569Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T4 | Passed |
|---|---|---|
| ornith-1.5:9b | **FAIL** does not compile, 3 att, 17.7 min | 0/1 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ornith-1.5:9b | T4 | 3 | 119 | 1156461 | 22099 | 358 | 554 | 120 | 5 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
