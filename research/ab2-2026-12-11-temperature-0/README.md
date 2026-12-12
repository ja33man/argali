# A/B at temperature 0: pruning, pitfalls and condensed output

This repeats [the first A/B](../ab-2026-12-11-pruning-pitfalls/README.md), which was inconclusive. This time sampling is fixed at temperature 0 and there are three rounds.

**Variants.** `baseline` is commit c6385eb. `after` is c4467aa, which adds three changes:

- pruning of stale tool results;
- file-type pitfalls for coder and test author;
- condensed command output.

**Setup.**

- **Models and tasks.** gemma4:e4b and ornith-1.5:9b, on T3 (minimax) and T4 (Compose screen with a hidden UI test).
- **Rounds.** Rounds 1–3, run in the order baseline, after, baseline, after.
- **Code.** Each variant comes from its own frozen worktree.
- **Harness.** The same harness for both. The UI test runs on the benchmark emulator only.

## Results

| Task | baseline | after |
|---|---|---|
| gemma4 T3 | PASS, PASS, PASS | PASS, PASS, PASS |
| gemma4 T4 | does not compile, UI 3/5, does not compile | does not compile, does not compile, crashes on launch |
| ornith T3 | 30/33, PASS, does not compile | 30/33, PASS, 31/33 |
| ornith T4 | UI 1/5, UI 4/5, does not compile | UI 4/5, UI 2/5, UI 4/5 |

| Total (12 runs each) | baseline | after | Change |
|---|---|---|---|
| Tasks passed | 4 | 4 | none |
| Runs that compiled with all unit tests green | 7 | 8 | +1 |
| UI checks passed (of 30 possible) | 8 | 10 | +2 |
| Prompt tokens | 4.64 M | 3.91 M | −16% |
| Time spent processing prompts | 1,484 s | 1,203 s | −19% |
| Output tokens | 145 k | 148 k | about the same |
| Wall time | 94 min | 86 min | −9% |
| Tool output pruned as stale | 0 | 125 k characters | |

## What can be concluded

- **The changes do not raise the pass rate here.** Both variants pass 4 of 12. The tasks that pass (gemma4 T3) and those that fail (the Compose screen) are the same in both.
- **They make the work cheaper.** The coder reads 16% fewer prompt tokens and spends 19% less time on prompt processing for the same outcome. Prompt processing is the main cost of a local agent run.
- **There is a small, not significant, improvement on the UI task.** In `after`, ornith's screen passes 4/5 UI checks in two of three runs, and it compiled in all three. In `baseline` that happened in one run of three. With three runs per cell this is a tendency, not a result.
- **Temperature 0 removes much of the noise.** gemma4 passes T3 in 6 of 6 runs here, against 2 of 4 at its default temperature in the first A/B. Build roles now default to 0.2.
- **Where tool output goes** (`after`):
  - `run_command`: 59%;
  - `read_file`: 26%;
  - `read_many_files`: 10%;
  - edits: 5%.

  Command output is still the largest share even when condensed. Many test runs are short, under the 3,000-character threshold, so they are kept whole. This is the next place to look.

## Runs replaced

- **baseline round 3, ornith T4.** The app built, but `adb install` failed right after the emulator booted: the package manager was not ready yet. That is a harness failure, not a model failure. The harness now waits for the package manager, retries installs, and reports such cases as `HARNESS-ERROR`. The pair was run again (`baseline-r3-rerun/`); it did not compile, and that result is used above.
- **after round 3, gemma4 T4.** "Process crashed" before any UI check. This is the model's app crashing on launch, so it counts as a failure.
