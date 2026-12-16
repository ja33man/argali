# Ollama tuning handoff

Updated December 15, 2026. Start with the first unchecked experiment below. [Project roadmap](ROADMAP.md) · [Measured results](../research/ollama-autotune-2026-12-13/README.md)

## Goal and acceptance

Make argali a dependable, dependency-free local coding CLI for existing projects and new apps across languages and stacks. On the current hardware (GTX 1080 Ti, 11,264 MiB VRAM, about 32 GB host RAM), the interactive agent should inspect, edit, verify and repair real projects within its tool and time budgets. It should report concrete remaining work when it exhausts a budget.

For a new app, the release check starts with one request in an empty workspace. Argali's `/build` plans and produces a runnable MVP. Verify the built app on the target platform, then send one small improvement request and independently verify the changed behavior. Repeat on a held-out stack. Keep shell approvals, sandboxing, and explicit tests-first mode available.

## Checkpoint

- **CLI recovery.** An empty answer gets one retry with thinking off. Models that advertise thinking default to off unless the caller overrides it. An announced next step or open todos from the current turn can trigger up to two continuations within the tool budget. An APK signing mismatch now explains the failure and how to preserve app data, and returns the original failure status.
- **E06 application.** Argali completed the four MVP tasks from an existing plan in 11.7 minutes and improved the board and AI in separate agent runs. Codex directly installed and launched the resulting APK on the USB phone with ADB. The nine cells, AI reply and block, and restart were checked. The fresh-request release check above remains open. [E06 evidence](../research/e06-mvp-2026-12-12/README.md)
- **Current benchmark profile.** Use `gemma4:12b` as coder, `num_ctx=16384`, thinking off, temperature 0, and the existing 2,000-character stale-result pruning threshold for `/build`. Use `gemma4:e4b` as a logic fallback candidate (3/3 in the earlier E06 minimax matrix). The shipped default model is still `qwen2.5-coder:14b`, `/build` still uses temperature 0.2 and defaults to tests-first, and interactive temperature follows the model unless set by the caller. [Configuration](../src/config.js)

| Tried | Result and decision |
|---|---|
| Models and temperature | The 12b passed 7/7 agent scenarios at both 0 and 0.15. The e4b passed 6/7 at 0. Use the 12b for broad coding and retain the e4b for hard logic. |
| 12K, 16K and 24K context | 24K was fastest on the passing C02 JavaScript refactor. The broader checks favored 16K. E01 passed 14/14 at 16K and 13/14 at 24K. E06 T4 passed 38/38 unit checks at both windows and 5/5 versus 3/5 hidden UI checks. T3 missed the blocking move at both windows (32/33). Keep 16K and consider 24K for tasks with measured context pressure. |
| Pruning and prefix cache | The aggressive E06 T4 run passed the same checks but took 26 model calls and 9m 32s versus 9 calls and 3m 44s. Keep the existing threshold. A fixed-prefix probe found cache reuse for the 12b. Reuse in real tool sessions remains open. |
| Hybrid Qwen | The installed tag `qwen4:35b-a3b-q4_K_M` reported 56.4B parameters and ran 60% CPU / 40% GPU. It passed the small Python repair but hit the eight-minute refactor budget with no edits and spent about 83% of that time evaluating prompts. Keep the Gemma roles. |
| Flash Attention and KV precision | On Ollama 0.40.22 with Vulkan, the current Gemma digest could not load at 16K with Flash Attention off. With Flash on, `q8_0` reduced peak VRAM from 9,253 to 8,845 MiB. Warm long prompts took about 62 seconds and C01 passed 3/3 under both cache types. The shared service still uses its original settings. |

## Resume here

1. [ ] **Compare `f16` with `q8_0` on E01 and E06.** Use `OLLAMA_FLASH_ATTENTION=1` for both arms and set `OLLAMA_KV_CACHE_TYPE` for each isolated, sequential Ollama process. Confirm version, model digest, backend, cache precision and residency from `/api/version`, `/api/show` or `ollama list`, runner logs, and `ollama ps`. The last runtime comparison used digest `e11a9fdb65ad`; the older context sweep used `6114515d63c1`. Use the same current digest, CLI revision, 16K context, temperature 0, thinking off, and task limits in both arms. Give each arm a fresh output directory and run on an otherwise idle GPU.
   - **E01:** Start with a fresh workspace outside the argali checkout and use [the clarified contract](../research/ollama-autotune-2026-12-13/e01-contract-v2.md). Run argali headlessly with `--num-ctx 16384 --think off --temperature 0 --max-tool-rounds 20` and the same ten-minute process limit in both arms. Independently run pytest and `python independent_evaluator.py --workspace "$E01_WORKSPACE"` from outside the model's writable sandbox. The evaluator is from `ollama-cli/benchmark-results/e01-qwen3-20261203-1117/independent_evaluator.py` in the earlier benchmark archive. Retrieve that unchanged file if the sibling checkout is absent.
   - **E06:** Preflight with `--models reference` on a dedicated disposable AVD. Run T3 and T4 with frozen unit tests and the hidden T4 UI judge. For every arm, share the same Gradle cache, use a fresh output directory, keep the 15-minute task budget and 6-minute attempt limit, and target only the benchmark emulator. See the [matrix instructions](../bench/build-matrix/README.md).
   - **Decision:** Record judge check counts and failures, elapsed time, prompt tokens and evaluation time, model calls, peak VRAM from `nvidia-smi`, and the effective cache type. Record timeouts and harness interruptions separately. Aim for E01 14/14 and T4 38/38 + 5/5 while checking whether T3 improves or regresses. Any failed frozen check is a failed task. Repeat an ambiguous comparison before recommending change. If recommending `q8_0` for the shared service, also run a smoke check from another app that uses it.
2. [ ] **Reduce prompt cost, then check sampling.** Compare a shorter argali coder system prompt against the current one with the same verified tasks and tool permissions. Then test temperature 0 versus 0.2 on the same profile. Try `top_p`, `top_k`, `min_p` or `repeat_penalty` one at a time if repeated failures justify a sampler experiment. Inspect template or stop sequences when a captured tool-call trace shows a protocol problem. Consider QLoRA only after repeatable quality failures, a verified training set, and an independent holdout. The competition review proposes independent experiments for scoped edits, behavioral feedback, and replaying compaction. [Paper Track review](../research/ollama-autotune-2026-12-13/README.md#gemma-4-developer-agent-paper-track-review-december-15)
3. [ ] **Run the fresh `/build` release check.** Start in an empty workspace with a request based on the [E06 brief](../bench/build-matrix/fixtures/e06-tictactoe/build/brief.md). Let argali plan, build and install the MVP on an explicitly selected emulator through the normal permission flow. Capture the launch and verify one bounded improvement against independent behavior checks. Record which steps argali completed and which were performed by the harness or operator. Repeat on a held-out stack, then change the default workflow and verify tests-first selection and legacy build resume. Keep the frozen-task matrix for coder comparisons.

```sh
# Set OLLAMA_HOST to the active isolated arm's HTTP URL.
# Set ARGALI_BENCH_AVD to the dedicated, wipeable emulator.
# Set ARGALI_BENCH_OUT separately for the reference and each measured arm.
# Use the same ARGALI_BENCH_SANDBOX for all sequential runs.
node bench/build-matrix/run.js --models gemma4:12b --tasks T3,T4 \
  --num-ctx 16384 --temperature 0 --prune-stale-min-chars 2000 \
  --headless --avd "$ARGALI_BENCH_AVD" --out "$ARGALI_BENCH_OUT" \
  --sandbox-home "$ARGALI_BENCH_SANDBOX"
```

The standard agent runner uses `OLLAMA_BASE_URL`. Use `node bench/run.js --models gemma4:12b --scenarios C01,C02 --num-ctx 16384 --think off --temperature 0` for the Python repair and JavaScript refactor. The [research log](../research/ollama-autotune-2026-12-13/README.md) records the earlier limits and the location of local raw outputs. Append a dated result with the CLI revision and model identity before changing this handoff. Keep raw private outputs under `bench-runs/` and use a temporary `ARGALI_HOME` for offline tests.

Flash Attention and KV precision are service settings shared by clients of the same Ollama instance. Request settings such as context, temperature and thinking depend on each caller or the defaults it uses. Argali's prompt, pruning, retries and workflow apply to argali. Decide where to apply a validated setting before changing the shared service or CLI defaults.
