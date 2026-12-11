# Build-mode model matrix 2026-12-11T05:46:49.277Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T1 | T3 | T4 | Passed |
|---|---|---|---|---|
| qwen2.5-coder:14b | **PASS** 15/15, 2 att, 4.2 min | **FAIL** 32/33, 2 att, 9.5 min | **FAIL** does not compile, 3 att, 14.4 min | 1/3 |
| qwen3:8b | **PASS** 15/15, 2 att, 4.5 min | **FAIL** does not compile, 2 att, 8.3 min | **FAIL** does not compile, 3 att, 12.7 min | 1/3 |
| gemma4:e4b | **PASS** 15/15, 1 att, 1.7 min | **PASS** 33/33, 1 att, 2.0 min | **FAIL** does not compile, 2 att, 3.9 min | 2/3 |
| nemotron-3.5-bolt:e4b | **PASS** 15/15, 1 att, 1.8 min | **FAIL** does not compile, 3 att, 10.2 min | **FAIL** 38/38 UI 3/5, 2 att, 3.6 min | 1/3 |
| mistral-nemo:12b-instruct-2407-q4_K_M | **FAIL** does not compile, 3 att, 1.8 min | **FAIL** does not compile, 3 att, 1.8 min | **FAIL** does not compile, 3 att, 3.6 min | 0/3 |
| ministral-3:8b | **PASS** 15/15, 2 att, 2.2 min | **FAIL** 32/33, 3 att, 16.0 min | **FAIL** does not compile, 3 att, 13.2 min | 1/3 |
| mimo-v2.6:9b | **PASS** 15/15, 2 att, 3.4 min | **FAIL** does not compile, 2 att, 11.7 min | **FAIL** does not compile, 3 att, 12.8 min | 1/3 |
| ornith-1.5:9b | **PASS** 15/15, 1 att, 2.9 min | **PASS** 33/33, 2 att, 7.9 min | **FAIL** does not compile, 3 att, 14.6 min | 2/3 |
| glm4:9b-chat-q4_K_M | **FAIL** does not compile, 3 att, 2.5 min | **FAIL** does not compile, 3 att, 2.2 min | **FAIL** does not compile, 2 att, 4.9 min | 0/3 |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | **FAIL** does not compile, 3 att, 2.7 min | **FAIL** does not compile, 3 att, 3.8 min | **FAIL** does not compile, 2 att, 1.8 min | 0/3 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| qwen2.5-coder:14b | T1 | 2 | 11 | 62220 | 1286 | 55 | 117 | 6 | 0 | 0 | 0 |  |
| qwen2.5-coder:14b | T3 | 2 | 10 | 70759 | 3980 | 67 | 428 | 9 | 0 | 0 | 0 |  |
| qwen2.5-coder:14b | T4 | 3 | 19 | 121575 | 6486 | 116 | 702 | 17 | 3 | 0 | 0 |  |
| qwen3:8b | T1 | 2 | 17 | 116758 | 6013 | 79 | 137 | 14 | 0 | 0 | 0 |  |
| qwen3:8b | T3 | 2 | 49 | 436195 | 9989 | 157 | 234 | 47 | 0 | 0 | 0 |  |
| qwen3:8b | T4 | 3 | 46 | 364340 | 12337 | 179 | 287 | 39 | 0 | 0 | 0 |  |
| gemma4:e4b | T3 | 1 | 3 | 19098 | 2447 | 22 | 47 | 2 | 0 | 0 | 0 |  |
| gemma4:e4b | T4 | 2 | 18 | 143854 | 7594 | 46 | 146 | 14 | 0 | 0 | 0 |  |
| nemotron-3.5-bolt:e4b | T1 | 1 | 5 | 26828 | 975 | 29 | 37 | 4 | 0 | 0 | 0 |  |
| nemotron-3.5-bolt:e4b | T3 | 3 | 30 | 262418 | 13978 | 160 | 404 | 26 | 0 | 0 | 0 |  |
| nemotron-3.5-bolt:e4b | T4 | 2 | 18 | 128588 | 3617 | 53 | 121 | 16 | 2 | 0 | 0 |  |
| mistral-nemo:12b-instruct-2407-q4_K_M | T1 | 3 | 3 | 15732 | 1099 | 30 | 36 | 0 | 0 | 0 | 0 |  |
| mistral-nemo:12b-instruct-2407-q4_K_M | T3 | 3 | 3 | 17485 | 1729 | 25 | 55 | 0 | 0 | 0 | 0 |  |
| mistral-nemo:12b-instruct-2407-q4_K_M | T4 | 3 | 7 | 38971 | 3830 | 64 | 122 | 3 | 0 | 0 | 0 |  |
| ministral-3:8b | T1 | 2 | 5 | 28065 | 1181 | 25 | 34 | 4 | 0 | 0 | 0 |  |
| ministral-3:8b | T3 | 3 | 56 | 484645 | 20328 | 199 | 605 | 52 | 0 | 0 | 0 |  |
| ministral-3:8b | T4 | 3 | 28 | 209361 | 16538 | 113 | 491 | 26 | 2 | 0 | 0 |  |
| mimo-v2.6:9b | T3 | 2 | 65 | 604719 | 18481 | 170 | 460 | 62 | 0 | 0 | 0 |  |
| gemma4:e4b | T1 | 1 | 6 | 33399 | 1770 | 25 | 31 | 5 | 1 | 0 | 0 |  |
| mimo-v2.6:9b | T1 | 2 | 16 | 119482 | 3679 | 68 | 88 | 15 | 3 | 0 | 0 |  |
| mimo-v2.6:9b | T4 | 3 | 59 | 500505 | 19257 | 230 | 475 | 62 | 2 | 0 | 0 |  |
| ornith-1.5:9b | T1 | 1 | 15 | 113485 | 2907 | 54 | 71 | 18 | 1 | 0 | 0 |  |
| ornith-1.5:9b | T3 | 2 | 47 | 431340 | 10235 | 138 | 254 | 46 | 2 | 0 | 0 |  |
| ornith-1.5:9b | T4 | 3 | 92 | 909714 | 17221 | 345 | 431 | 97 | 8 | 0 | 0 |  |
| glm4:9b-chat-q4_K_M | T1 | 3 | 5 | 24059 | 3737 | 25 | 93 | 0 | 0 | 0 | 0 |  |
| glm4:9b-chat-q4_K_M | T3 | 3 | 4 | 19219 | 3594 | 18 | 89 | 0 | 0 | 0 | 0 |  |
| glm4:9b-chat-q4_K_M | T4 | 2 | 4 | 16893 | 10099 | 12 | 255 | 0 | 0 | 0 | 0 |  |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | T1 | 3 | 3 | 16727 | 2897 | 36 | 90 | 0 | 0 | 0 | 0 |  |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | T3 | 3 | 3 | 18339 | 5200 | 33 | 166 | 0 | 0 | 0 | 0 |  |
| deepseek-coder-v2:16b-lite-instruct-q4_0 | T4 | 2 | 2 | 9987 | 2017 | 24 | 60 | 0 | 0 | 0 | 0 |  |

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass).
