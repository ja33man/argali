# E06: from a week of tests-first builds to a working app in an evening

**Goal.** Build E06 with `/build` and local models only (one 11 GB GPU): a Kotlin / Jetpack Compose tic-tac-toe app where the human plays X against an unbeatable minimax CPU, with status text and a restart button. Then run it on a device.

This page records what happened, including what did not work.

## The final app (emulator)

| MVP as built | After one improvement round |
|---|---|
| ![MVP](screenshots/2-mvp-after-a-move.png) | ![Improved](screenshots/4-improved-blocks.png) |

On the left, the MVP after one move. The empty cells had no border, so the board was invisible ([before any move](screenshots/1-mvp-board-invisible.png)), and the CPU did not block a winning line.

On the right is the app after one improvement round with argali's normal agent mode. The grid is visible and there is an Exit button. The CPU answers a corner with the center and blocks X's two-in-a-row at cell 2.

The source is in [app-source/](app-source/), and the build report is in [build-report.md](build-report.md).

## USB phone check

The archived build's APK was installed with a direct ADB command on the selected USB phone and launched successfully. The install succeeded as an update. An ADB-driven check found nine empty clickable cells and the “Your turn” status. After X at cell 0, the CPU took cell 4. After X at cell 1, the CPU blocked at cell 2. Restart cleared all nine cells and restored “Your turn.”

## What happened

### 1. Tests first: about a week, no app

`/build` first asked a test author model to write each task's tests from its contract, before any code existed. The coder then had to make the locked tests pass.

With 7–12B models, writing correct tests turned out to be harder than writing the code. Almost every stop came from the tests. Each was fixed in argali with a general rule, most of them deterministic:

| What the test author did | argali's fix |
|---|---|
| Left a test file empty | test files without test cases are never locked |
| Used a later task's class (GameState in T1's tests) | those test cases are cut out by brackets, and the author is told up front |
| Misused its own helper function | errors in calls to helpers the test defines go back to the author |
| Declared fake copies of `Board`, `GameState` and so on inside a test, shadowing the real classes | such declarations are cut out |
| Used `makeMove(...)`'s nullable result as non-null | `!!` is added in Kotlin tests without a model |
| Named a test with `;` in backticks (illegal on the JVM) | the name is cleaned; syntax errors in tests go to the author |
| Wrote markdown into a file name (``MinimaxAITest.kt`)\n``) | such paths are refused; the quarantine never crashes |

On the reviewer side:

- **The arbiter reasoned about tests that were not failing.** A ruling must now name a failing test.
- **The arbiter called a correct test wrong**, namely the contract's own example "after 0,4,1 O blocks at 2". The author then changed the test to match the buggy code. Contract examples are now authoritative, and the author may never change such an expectation.

Infrastructure failures in the same period:

- **The Ollama server rebooted.** The build now pauses instead of failing the tasks.
- **Model runs were used up on the test author's mistakes.** In one task the author took 5 of the task's 12 runs.

T1 and T2 were finished this way. T3, the minimax, never got through its test author.

### 2. Code first, then tests

`build.testsFirst: false` makes the coder write the code first. The test author then writes tests against it, taking names and types from the code and expected values from the contract.

This removed most compile errors in tests. It still depended on the test author and the arbiter, and it was the arbiter's wrong ruling that let a beatable AI almost pass.

### 3. MVP: 12 minutes

`build.tests: false` drops tests altogether, so each step only has to build. T3 and T4 were done in one attempt each, and the whole build finished in 11.7 minutes.

Installing over an older APK signed with a different debug key failed, so the old version was uninstalled by hand on the benchmark emulator. The app ran with two visible problems: an invisible board, and an AI that does not block.

### 4. Improve it like a normal project

Each fix was one plain request to argali's normal agent mode (`argali -p "..."`):

| Request | Model | Result |
|---|---|---|
| Fix the minimax; the verified minimax tests (8 cases, including an exhaustive "never loses") were added and may not be changed | gemma4:12b | **Failed.** First it returned empty answers (thinking on), then after several edits it stopped with "remaining: implement the fix" |
| Rewrite `MinimaxAI.kt` from the contract | gemma4:e4b | **Passed.** All 38 tests pass; the test file was unchanged (checksum) |
| Visible 3×3 grid and an Exit button | gemma4:12b | Built the UI, but stopped saying what it still had to do (move `LocalContext.current`) |
| Fix that compile error | gemma4:12b | **Passed.** Builds, all tests pass |

Checked independently after each step: `./gradlew testDebugUnitTest assembleDebug`, a checksum of the protected tests, then install and play on the emulator.

## Lessons

These are also in [docs/ROADMAP.md](../../docs/ROADMAP.md).

- **With small models, build a working version first, then add tests where they matter.** Here that meant only the minimax, with tests that were already verified.
- **The best model differs by job.** gemma4:12b was good at the Compose UI. gemma4:e4b was good at the algorithm, where the 12B model failed.
- **New CLI weaknesses** from this round, now on the roadmap:
  - a thinking model can return empty text in agent mode; retry with thinking off, and default coders to thinking off;
  - a model can end its turn announcing a next step or with open todo items; continue it, with a bound;
  - an APK signed with a different debug key cannot be installed over an older one; explain this instead of failing silently.
