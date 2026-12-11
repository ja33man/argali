# A/B: stale-result pruning and conditional pitfalls (inconclusive)

**Question.** Do two changes help the coder of `/build`?

- **Pruning.** Tool results that later steps made stale are dropped from the prompt (`src/context-prune.js`).
- **Pitfalls.** The template's file-type pitfalls are shown to the coder and the test author (`src/build/gotchas.js`, `templates/android-compose/GOTCHAS.md`).

**Setup.**

- **Variants.** `baseline` is commit c6385eb; `after` is d361c77, which adds both changes and the tool-output accounting.
- **Harness.** Both use the same harness: [`bench/build-matrix`](../../bench/build-matrix/README.md), with the UI judge running on the benchmark emulator only.
- **Models and tasks.** gemma4:e4b and ornith-1.5:9b, on tasks T3 (minimax) and T4 (Compose screen).
- **Rounds.** Two rounds, run in the order baseline, after, baseline, after.
- **Sampling.** Each model's default temperature.

| | gemma4 T3 | gemma4 T4 | ornith T3 | ornith T4 | Passed |
|---|---|---|---|---|---|
| baseline | PASS, PASS | fail, fail | fail, fail (32/33) | UI 0/5, fail | 2/8 |
| after | fail (30/33), fail | fail, fail | **PASS**, fail | **UI 3/5**, fail | 1/8 |

## What can and cannot be concluded

- **Overall effect: none can be claimed.** The same model on the same task without any change passes in one round and fails in the next. For example, ornith T3 with the `after` code passed in 2.6 min and failed after 15.8 min. Two rounds at the models' default temperatures (about 0.7–1.0) cannot separate the effect from that spread.
- **gemma4 T3 went from 2/2 to 0/2.** Pruning never fired in those runs (0 characters pruned). The only difference in their prompts was five general Kotlin lines. The failures were ordinary coding errors: invoking a property as a function, a wrong return type, and a wrong tie-break. So harm cannot be ruled out either, but nothing points to it.
- **A targeted pitfall worked where it applied.** ornith's T4 screen had no `testTag` at all in `baseline` (UI 0/5). In `after` it had five, as the pitfall says, and the UI test got 3/5. The two remaining failures are game logic: the CPU does not answer a move.
- **Pruning works as a mechanism.** It removed 97,614 of 470,405 characters of tool output (21%) in the `after` runs.
- **Where tool output goes** (the `after` runs):
  - `run_command`: 48% (mostly Gradle progress lines);
  - `read_file`: 41%;
  - `read_many_files`: 7%;
  - `edit_file` and `write_file` together: 4%.

  Reading dominates, writing is small, as the design notes on context engineering argue.

## Follow-ups made because of this run

- **Build roles use temperature 0.2 by default** (`build.temperature`). The benchmark can fix the temperature (`--temperature`), so a repeat measures the code rather than the sampling.
- **Long command output is condensed for the model without a model** (`src/output-condense.js`). It keeps the errors, failing tests with the top of their stack, and the start and end of the log; progress lines are left out and project paths are shown relative.
- **The measurement is being repeated** with three rounds at temperature 0.

## Caveat

The Compose pitfalls were written from mistakes models made on T4 in the [main matrix](../build-matrix-2026-12-11/README.md). They are general Compose and JUnit facts, not task solutions, but they were chosen knowing this task.

An earlier attempt at this A/B is not included. Its UI judge ran Gradle's connected tests on every attached device, and that bug is now fixed.
