# Build-mode model matrix 2026-12-12T07:26:14.344Z

Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama 0.40.19 at <ollama-host>. num_ctx 16384, temperature 0, think off, task budget 15 min / 12 runs, attempt limit 6 min, no fallback model, tests frozen, no task review.

Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.

| Model | T3 | T4 | Passed |
|---|---|---|---|
| ornith:9b-q8_0 | **FAIL** 29/33, 3 att, 14.2 min | **FAIL** 38/38 UI 1/5, 2 att, 7.4 min | 0/2 |
| olmo-3:7b-instruct | **FAIL** does not compile, 2 att, 4.0 min | **FAIL** does not compile, 3 att, 11.4 min | 0/2 |
| olmo-3:7b-think | **FAIL** does not compile, 3 att, 18.4 min | **FAIL** does not compile, 2 att, 12.4 min | 0/2 |
| gemma4:12b | **PASS** 33/33, 1 att, 6.0 min | **FAIL** 38/38 UI 0/0, 1 att, 3.2 min | 1/2 |
| bonsai-2:27b | **FAIL** 32/33, 2 att, 12.1 min | **FAIL** 38/38 UI 0/0, 3 att, 18.5 min | 0/2 |
| qwen3.5:9b | **FAIL** 31/33, 2 att, 12.1 min | **FAIL** does not compile, 3 att, 15.8 min | 0/2 |

| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ornith:9b-q8_0 | T3 | 3 | 52 | 446254 | 17399 | 204 | 572 | 48 | 0 | 0 | 0 |  |
| ornith:9b-q8_0 | T4 | 2 | 26 | 211805 | 7901 | 132 | 255 | 34 | 1 | 0 | 0 |  |
| olmo-3:7b-instruct | T3 | 2 | 11 | 72727 | 3130 | 90 | 78 | 2 | 0 | 0 | 0 |  |
| olmo-3:7b-instruct | T4 | 3 | 27 | 156267 | 15203 | 169 | 384 | 6 | 0 | 0 | 0 |  |
| olmo-3:7b-think | T3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| olmo-3:7b-think | T4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| gemma4:12b | T3 | 1 | 9 | 65514 | 5443 | 101 | 183 | 9 | 0 | 0 | 0 |  |
| gemma4:12b | T4 | 1 | 8 | 53438 | 2631 | 70 | 80 | 7 | 0 | 0 | 0 |  |
| bonsai-2:27b | T3 | 2 | 26 | 224795 | 5652 | 367 | 230 | 31 | 2 | 0 | 0 |  |
| bonsai-2:27b | T4 | 3 | 25 | 204193 | 2201 | 414 | 88 | 51 | 1 | 0 | 0 |  |
| qwen3.5:9b | T3 | 2 | 19 | 155212 | 17180 | 85 | 529 | 18 | 0 | 0 | 0 |  |
| qwen3.5:9b | T4 | 3 | 92 | 835641 | 17670 | 307 | 535 | 86 | 6 | 0 | 0 |  |

## Where tool output goes

Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.

| Tool | Characters | Share |
|---|---|---|
| read_file | 177897 | 51% |
| run_command | 162846 | 47% |
| write_file | 5503 | 2% |
| edit_file | 1246 | 0% |
| list_files | 616 | 0% |
| search_text | 464 | 0% |

Stale tool output removed from prompts: 73284 characters.

Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass); HARNESS-ERROR = the emulator failed (boot or install), not the model: rerun the pair.
