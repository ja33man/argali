# Which local model can be the coder of `/build`? (December 2026)

Ten local models, each running as the coder of argali's build mode, implemented the same three tasks of a real Android project. The method and harness are in [`bench/build-matrix/`](../../bench/build-matrix/README.md); `summary.md` and `results.json` here are its output. Each `runs/<model>-<task>/` folder holds:

- the CLI log;
- the judge log;
- the build log;
- the decisions;
- the code the model wrote.

**Setup:**

- **Server:** Ollama 0.40.19 on one 11 GB GPU (GTX 1080 Ti) with 32 GB RAM.
- **Model settings:** `num_ctx` 16384, thinking off.
- **Limits:** a task budget of 15 min and 12 model runs; 6 min per attempt; at most 3 attempts.
- **Tests:** frozen; no fallback model; no task review.

**Project:** E06 tic-tac-toe, Kotlin with Jetpack Compose. The tasks:

- **T1:** board model, 14 tests;
- **T3:** an unbeatable minimax AI, 8 tests, one of them exhaustive;
- **T4:** status text, Compose screen and activity; 5 unit tests, then 5 hidden UI tests on a freshly wiped emulator.

## Results

| Model | Size | T1 | T3 | T4 | Passed | Time |
|---|---|---|---|---|---|---|
| gemma4:e4b | 7.5B | PASS | **PASS** | does not compile | 2/3 | 8 min |
| ornith-1.5:9b | 9.0B | PASS | **PASS** | does not compile | 2/3 | 25 min |
| nemotron-3.5-bolt:e4b | 7.5B | PASS | does not compile | unit 38/38, UI 3/5 | 1/3 | 16 min |
| qwen2.5-coder:14b | 14.8B | PASS | 32/33 | does not compile | 1/3 | 28 min |
| ministral-3:8b | 8.9B | PASS | 32/33 | does not compile | 1/3 | 31 min |
| qwen3:8b | 8.2B | PASS | does not compile | does not compile | 1/3 | 26 min |
| mimo-v2.6:9b | 9.0B | PASS | does not compile | does not compile | 1/3 | 28 min |
| mistral-nemo:12b | 12.2B | no tool calls | no tool calls | no tool calls | 0/3 | 7 min |
| glm4:9b | 9.4B | no tool calls | no tool calls | no tool calls | 0/3 | 10 min |
| deepseek-coder-v2:16b-lite | 15.7B | no tool calls | no tool calls | no tool calls | 0/3 | 8 min |

Before the models, the reference code ran through the same harness and judge and passed all three tasks, UI tests included. This shows that the tests and the judge are sound.

## Findings

1. **No model completed the UI task (T4).**
   - Seven models did not get a Compose screen to compile. They imported names that do not exist, misused `MutableState`, or missed the `testTag` import.
   - nemotron compiled and passed every unit test. Its screen kept a stale copy of the state, so taps changed nothing; only the UI test on the emulator caught this. The unit tests alone would have passed it.
2. **The minimax task separates the models.**
   - Only gemma4:e4b (2.0 min, one attempt) and ornith-1.5:9b (7.9 min) passed.
   - qwen2.5-coder:14b and ministral-3:8b failed the same case. Their AI does not take a winning move when it can: it answers 3 or 7 instead of 6.
3. **Size does not predict the result.** The best model, gemma4:e4b, is the smallest here, and it is the fastest too: 196k prompt tokens in total. The 12–16B models are qwen2.5-coder:14b, mistral-nemo, and deepseek-coder-v2. They passed 1, 0 and 0 tasks.
4. **Three models never used a tool.** mistral-nemo, glm4 and deepseek-coder-v2 wrote code in markdown or prose and claimed to be done. For mistral-nemo the answer began with a bare `[TOOL_CALLS]`. These 9 failures say more about tool-calling ability than about coding. argali now reminds such a model and then switches it to text tool mode. With that, the three models do edit files, but they still pass nothing; see the [addendum](../build-matrix-2026-12-11-tool-reminder/README.md).
5. **The guard rails held.** In the final runs:
   - **Hung attempts:** no attempt hung, and no worker had to be killed.
   - **Refusals:** the CLI refused 24 actions in total. These were writes to locked tests or to other tasks' files, and shell commands outside the allowlist. Each refusal came with a reason.
   - **Same error twice:** the run stopped instead of looping.
   - **Budgets:** one run (ministral-3:8b T3) took 16.0 min against a 15-min budget. The budget is checked before each model run, so the last attempt can go up to the 6-min attempt limit past it.

**Recommended roles for this GPU:**

- `gemma4:e4b` as the coder.
- `ornith-1.5:9b` as the fallback coder.
- For UI work, neither is reliable yet. Keep the hidden UI test, or a human, in the loop.

## How this run was conducted, including discarded runs

The matrix was run three times. Only the final results are counted.

1. **The first attempt was stopped after 5 pairs** (`../build-matrix-2026-12-11-aborted`, not included here). In T4, qwen2.5-coder:14b rewrote `settings.gradle.kts` and broke the build. The CLI let the coder change any file except the locked tests. Now the coder may change only its task's files and new helper files. The matrix was restarted from zero.
2. **The machine went to sleep at night.** Ten results recorded after that were invalid: 2 timeouts and 7 models marked unavailable. They were removed and run again. The harness now keeps the Mac awake, detects sleep (wall-clock against monotonic time), discards the affected pair, and stops instead of recording an unreachable server as a model failure.
3. **Two T1 runs (gemma4, mimo) were run again twice.**
   - The first scope rule let a coder create another task's file, here `GameState.kt` from T2, and refused edits to a file the coder had just created.
   - After that was fixed, the harness still removed later tasks from the plan, so the CLI could not know whose file `GameState.kt` was.

   Both are fixed, and the logs of every other pair were checked: none of them wrote another task's file. The final T1 runs of gemma4 and mimo both passed with the full rule, which refused `GameState.kt`.

`harness.log` keeps the whole history, including the removed runs; `results.json` holds only the final 30.

The fixture's `StatusTest.kt`, the UI test and the reference T4 code were written by hand. The model that wrote tests in the original E06 build left `StatusTest.kt` empty. Since then, the CLI never locks a test file without test cases.

**Correction (found later on the same day).** The hidden UI test ran through Gradle's `connectedDebugAndroidTest`, which ignores `ANDROID_SERIAL`. It ran on every attached device, not only the freshly wiped benchmark emulator. In this matrix that meant one more emulator on the machine; no phone was attached. A case counted as failed if it failed on any device. Only one model reached the UI test, nemotron-3.5-bolt:e4b on T4. Its 3/5 stands: its screen ignores taps, which fails on any device. The harness now builds the APKs without a device, installs them with `adb -s` on the benchmark emulator only (after checking its AVD name), and runs the instrumentation itself. It also requires every UI test to report, so a crash cannot pass as fewer tests.

