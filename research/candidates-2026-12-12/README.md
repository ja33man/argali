# Six more coder candidates, and a first pass of the UI task

**Question.** Six models that fit an 11 GB GPU had not been tried yet. Can any of them do better than the current coder, gemma4:e4b, especially on the Compose screen (T4), which no local model had passed?

**Setup.**

- **Code and harness.** The same as the `after` side of [the temperature-0 A/B](../ab2-2026-12-11-temperature-0/README.md): pruning, file-type pitfalls and condensed output. That makes the results directly comparable with gemma4:e4b and ornith-1.5:9b from that run.
- **Tasks.** T3 (minimax) and T4 (Compose screen, with the hidden UI test on a clean emulator).
- **Sampling.** Temperature 0, two rounds.
- **Thinking.** olmo-3:7b-think ran with thinking on; every other model ran with it off.

| Model | Size on disk | T3 passed | T4 passed | T4 UI checks | Average time per run |
|---|---|---|---|---|---|
| **gemma4:12b** | 8.0 GB | 1/2 | **2/2** | 5/5, 5/5 | 7.8 min |
| ornith:9b-q8_0 | 9.5 GB | 0/2 | 1/2 | 5/5, 1/5 | 11.2 min |
| qwen3.5:9b | 6.6 GB | 1/2 | 0/2 | does not compile | 12.3 min |
| bonsai-2:27b | 8.3 GB | 0/2 (32/33 twice) | 0/2 | does not compile | 12.2 min |
| olmo-3:7b-instruct | 4.5 GB | 0/2 | 0/2 | does not compile | 9.6 min |
| olmo-3:7b-think | 4.5 GB | 0/2 | 0/2 | does not compile | 15.4 min |
| *gemma4:e4b (A/B, 3 runs)* | 6.6 GB | *3/3* | *0/3* | *none* | *5.3 min* |
| *ornith-1.5:9b (A/B, 3 runs)* | 6.6 GB | *1/3* | *0/3* | *4/5, 2/5, 4/5* | *9.1 min* |

## Findings

1. **gemma4:12b is the first local model to pass the UI task, and it did so in both runs.**
   - It took 3.2 and 3.7 min. Its screen keeps state inside the composable, sets every test tag, and calls the minimax AI after the human's move.
   - It also passed T3 once. The other T3 run reached 29/33.
   - It is the larger sibling of gemma4:e4b. The smaller model is better at T3 (3/3) but never passed T4.
2. **ornith:9b-q8_0 passed T4 once** (UI 5/5). The other run got 1/5. The 8-bit build fits 11 GB fully on the GPU (9.2 GB with a 16k context). It is slower than the 4-bit ornith-1.5 and passed T3 in neither run.
3. **bonsai-2:27b** (27B ternary weights in 8.3 GB) runs fully on the GPU at about 25 tokens/s of output on an old Pascal card, but processes prompts slowly. It came within one test of passing T3 twice and never passed T4.
4. **olmo-3, instruct and think, failed all tasks.** Thinking made each run longer (15.4 min on average) without helping, and twice the model never wrote the function the tests needed. Its low tool-calling score on its own model card (BFCL 49.8) fits what we saw.
5. **qwen3.5:9b** passed T3 once and never compiled T4.

**Recommended roles for an 11 GB GPU:**

- **Coder: gemma4:12b.**
- **Fallback: gemma4:e4b.** It is fast and the most reliable at logic (T3 3/3).

Both are one family, so the fallback brings speed and logic strength rather than a different point of view. That is a trade-off worth revisiting with more runs.

## Harness failures found and fixed during this run

- **First run with the clean-snapshot emulator.** It boots once, saves a clean snapshot, and restores it before every UI check: about 6 s instead of a 2–3 min cold boot.
- **Restore problem.** In round 2, two T4 runs (gemma4:12b, bonsai-2:27b) compiled with all unit tests green, but no UI test reported. The emulator log showed `ANR in com.example.tictactoe — failed to complete startup`: the system could not start the app process. That happened right after a snapshot restore, while Google Play services were restarting, with no app code involved.
- **Fix.** The judge now waits after a restore, clears the log, reruns the UI test once on such a startup failure, and reports a repeat as `HARNESS-ERROR`.
- **Reruns.** Both pairs were run again with the fixed judge (`r2-rerun/`), and those results are used above. gemma4:12b passed again (UI 5/5). bonsai-2:27b did not compile the second time.
- **A doubt about the A/B.** In the temperature-0 A/B, one gemma4:e4b T4 run counted as "app crashed" with all unit tests green. That run used a cold-booted emulator, but the cause may have been the same startup failure. It can no longer be checked, so that one data point is uncertain.
