# Build-mode model matrix 2026-12-11T14:55:30.402Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T1 | T3 | T4 | Passed |
|---|---|---|---|---|
| mistral-nemo:12b-instruct-2407-q4_K_M | **FAIL** does not compile, 3 att, 12.3 min | **FAIL** 30/33, 3 att, 6.3 min | **FAIL** does not compile, 2 att, 3.8 min | 0/3 |
| glm4:9b-chat-q4_K_M | **FAIL** does not compile, 2 att, 7.4 min | **FAIL** does not compile, 3 att, 4.9 min | **FAIL** does not compile, 2 att, 3.8 min | 0/3 |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | **FAIL** does not compile, 3 att, 8.4 min | **FAIL** does not compile, 2 att, 4.9 min | **FAIL** does not compile, 3 att, 4.6 min | 0/3 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| mistral-nemo:12b-instruct-2407-q4_K_M | T1 | 3 | 36 | 298086 | 5859 | 442 | 193 | 29 | 0 | 0 | 0 |  |
| mistral-nemo:12b-instruct-2407-q4_K_M | T3 | 3 | 12 | 86465 | 4568 | 174 | 149 | 10 | 0 | 0 | 0 |  |
| mistral-nemo:12b-instruct-2407-q4_K_M | T4 | 2 | 7 | 36595 | 3631 | 79 | 117 | 1 | 0 | 0 | 0 |  |
| glm4:9b-chat-q4_K_M | T1 | 2 | 5 | 21429 | 9148 | 31 | 233 | 1 | 0 | 0 | 0 |  |
| glm4:9b-chat-q4_K_M | T3 | 3 | 13 | 80992 | 8194 | 60 | 205 | 1 | 0 | 0 | 0 |  |
| glm4:9b-chat-q4_K_M | T4 | 2 | 9 | 57704 | 6608 | 41 | 165 | 4 | 0 | 0 | 0 |  |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | T1 | 3 | 9 | 62164 | 12115 | 47 | 414 | 0 | 0 | 0 | 0 |  |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | T3 | 2 | 6 | 43015 | 6536 | 44 | 224 | 2 | 0 | 0 | 0 |  |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | T4 | 3 | 10 | 77538 | 4151 | 85 | 134 | 15 | 0 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
