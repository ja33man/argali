# Gemma CLI tuning after the E06 fixes

The first round ran the existing argali agent scenarios on the GTX 1080 Ti with 11 GB VRAM. It used Ollama 0.40.19, the macOS Seatbelt sandbox and the CLI after the empty-response, unfinished-work and APK diagnostics fixes. The benchmark ran once per scenario and configuration with thinking off, a 90 s request timeout and 16,384 context tokens. T19 used its own fixed 8,192-token window.

| Model | Build digest | Weights |
|---|---|---|
| `gemma4:12b` | `6114515d63c1` | Q4_K_M |
| `gemma4:e4b` | `dc35e8d9c606` | Q4_K_M |

## Temperature 0 baseline

| Scenario | gemma4:12b | gemma4:e4b |
|---|---|---|
| T05 Read a file | Pass | Pass |
| T06 Find a function | Pass | Fail |
| T13 Return JSON | Pass | Pass |
| T15 Edit a file | Pass | Pass |
| T17 Handle a tool error | Pass | Pass |
| T19 Retain context | Pass | Pass |
| C01 Repair a failing test suite | Pass | Pass |
| **Passed** | **7/7** | **6/7** |
| Mean scenario time | 27.4 s | 22.9 s |

In T06, e4b sent a comma-separated list of paths as one `search_text.include` glob and reported that the function was missing. Both models retained the required fact in T19 and passed the independent C01 test rerun. The first scenario for each model includes any model-load delay. One run per configuration gives an initial measurement only.

## Temperature 0.15

At 0.15, `gemma4:12b` also passed 7/7. The mean time was 27.0 s against 27.4 s at temperature 0. The first file read took 41.9 s against 12.4 s, and T19 took 50.2 s against 83.9 s. C01 took 60.1 s in both rounds. Both rounds made 22 model requests and processed about 36.7k prompt tokens. Keep temperature 0 as the comparison baseline until repeated runs show a consistent benefit.

## Prompt-cache probe

At 16K context, the built-in short probe detected prefix reuse for `gemma4:12b`. The result applies to the probe's unchanged prefix. Cache reuse during longer tool-heavy sessions still needs measurement. The `gemma4:e4b` probe timed out.

## E01 Python Task Manager

The headless CLI ran the original archived E01 prompt using the same two models at 16K, temperature 0 and thinking off. Each started in its own empty workspace under the repository's ignored benchmark folder and therefore inherited the repository's project instructions. The archived evaluator and pytest were rerun independently in the shell sandbox after each agent run.

| Model | Agent time | Independent evaluator | Independent pytest |
|---|---|---|---|
| `gemma4:12b` | 2 min 48 s | 11 of 14 passed | 11 passed |
| `gemma4:e4b` | 4 min 40 s | 3 of 5 reported checks passed | 12 passed, 1 failed |

For the 12b, two evaluator checks expected positional arguments where the model used options. The README missed an expected setup or usage command. For the e4b, the evaluator's application checks stopped because it passes the constructor keyword `storage_file` and the model implemented `storage_path`. Its generated pytest suite also failed the invalid storage shape case. The prompt leaves the exact CLI argument syntax and constructor keyword unspecified. Keep the archived scores and specify both interfaces in the next version of the benchmark contract.

## Context window sweep

The sweep held the model digest, temperature 0, thinking off and seed 42 fixed. Each window was warmed once before running C01 and C02 in fresh workspaces. C01 repairs a Python module against existing tests. C02 migrates a shared JavaScript function and four callers across roughly 26k characters of source. Its judge requires all five source reads, intact catalogs and test code, and a passing independent `node --test` run. The original C02 fixture failed and the reference refactor passed in the judge preflight. The live time limits were 3 minutes for C01 and 8 minutes for C02.

| Context | C01 | C02 | C02 prompt processing | C02 compactions | C02 peak prompt |
|---|---|---|---|---|---|
| 12,288 | Pass in 38.8 s | Pass in 209.1 s | 153.4 s | 5 | 6,512 tokens |
| 16,384 | Pass in 37.6 s | Fail in 294.1 s | 235.0 s | 2 | 9,980 tokens |
| 24,576 | Pass in 37.6 s | Pass in 157.7 s | 116.6 s | 0 | 13,587 tokens |

At 16K, the refactor passed all source-read and preservation checks. It used the key `price` in the callers where the implementation expected `subtotal`. The model hit the tool-round limit before fixing the mismatch. At 24K it took 14 model requests against 19 at 12K and finished C02 about 25% faster. The short Python case took about the same time at all three windows.

Ollama confirmed the requested window and reported full GPU residency at all three sizes. The GPU driver reported 11,264 MiB total. During the live benchmarks, the peak measured by `nvidia-smi` was 9,142 MiB at 12K and 9,382 MiB at 24K. At 16K, an on-demand reading from the first run was 9,222 MiB. The later warm replay of a 10,784-token prompt measured a peak of 9,218 MiB across 85 samples. These are total GPU memory figures from the driver.

Use 24K as the candidate for repeat runs on E01 and E06, with 16K as the historical comparison. One round per window gives an initial result. The 16K failure alone cannot establish a causal link with context size.

## E01 confirmation with an explicit contract

The repeated E01 run used [the clarified contract](e01-contract-v2.md) and the original archived evaluator. The fresh workspaces were outside the argali checkout, so they had no inherited repository instructions. Argali ran the same model and temperature in both arms with thinking off, a 20-tool-round budget and a 10-minute process limit. The evaluator and pytest ran independently in Seatbelt after each run.

| Context | Independent evaluator | Independent pytest | Agent time | Model calls | Prompt tokens | Prompt processing |
|---|---|---|---:|---:|---:|---:|
| 16,384 | **14/14** | 9 passed | 149.0 s | 11 | 43,749 | 49.5 s |
| 24,576 | **13/14** | 9 passed | 150.3 s | 10 | 38,488 | 48.4 s |

At 24K, the CLI constructed `TaskManager()` before entering the `try` block. Malformed JSON therefore produced a traceback even though the CLI had a `StorageError` handler and all of the model's pytest checks passed. At 16K the model attempted a shell command to create the tests directory. The benchmark allowlist denied it, and the model used the file tools and finished with all checks green. Neither arm compacted its context. E01 gives no basis for making 24K the default. It also shows why the independent check needs to exercise the actual CLI.

## First pruning comparison at fixed 24K

C02 was rerun with the same model, seed 42, temperature 0 and thinking off. The control left stale-result pruning disabled. The second arm used the build-mode threshold of 2,000 characters.

| Pruning | Independent judge | Agent wall time | Prompt tokens | Prompt processing | Stale output removed |
|---|---|---:|---:|---:|---:|
| Off | 2/2 passed | 157.1 s | 119,979 | 116.7 s | 0 |
| 2,000 characters | 1/2 passed before timeout | 2,030.5 s | 76,928 | 200.5 s | 12,686 chars |

The control repeated its earlier passing time within a second. In the pruning arm the request aborted on a timeout after three of the five implementation files had been edited. The elapsed wall time exceeded the intended eight-minute budget by more than 25 minutes. The runner had no sleep detector in this attempt. Keep the observed pruning counts and discard the arm for timing or quality comparisons. E06's queued start also timed out while waiting for C02 and was restarted directly under `caffeinate`, with no overlapping model requests.

The replay used `caffeinate` and compared wall time with a monotonic clock. The clocks differed by 3 ms. A model request timed out at 215.3 s of task elapsed time. The model had migrated only the provider, so one of the two independent checks passed. It made nine requests and evaluated 40,786 prompt tokens in 113.5 s. The pruning threshold had removed zero characters by the timeout. This replay measures a genuine request timeout, with no exposure to the pruning change before failure.

## E06 confirmation on a dedicated emulator

A new headless Android API 37 emulator was created for this comparison. The known-good reference passed T3 with 33/33 unit tests and T4 with 38/38 unit tests plus 5/5 hidden UI tests. The reference exercised the build and judge without a model. The model comparison uses frozen tests, no fallback, a shared Gradle cache, temperature 0, thinking off, a 15-minute task budget, a 6-minute attempt limit, and a 2,000-character pruning threshold at both windows. The judge targets only the temporary emulator.

At 16K, T3 reached 32/33 after three attempts and 16.4 minutes. The unresolved check expected the CPU to block at cell 2 in the middle of a game. The run used 28 model calls and 237,613 prompt tokens, spent 359.0 s evaluating prompts, and removed 8,215 stale characters. The final attempt ended inside its six-minute limit after starting before the task deadline.

At 16K, the independent T4 judge passed 38/38 unit tests and 5/5 UI tests. Argali completed the coding task in 3 min 44 s. It spent 80.6 s evaluating 64,893 prompt tokens. No stale result met the 2,000-character pruning threshold.

At 24K, T3 also reached 32/33 with the same blocking failure. It stopped after two actual coder attempts when the error repeated. The run took 11 min 15 s, used 22 model calls and 203,340 prompt tokens, spent 335.6 s evaluating prompts, and removed 12,672 stale characters. The shorter wall time includes the earlier stop with a failed verdict.

At 24K, T4 took 2 min 31 s, passed 38/38 unit tests and passed 3/5 hidden UI tests. The corner test observed an empty cell after the human tap, and the whole-game test still saw `Your turn`. The generated board used empty text and padded boxes with no minimum cell size. The run spent 63.2 s evaluating 52,585 prompt tokens. No stale result met the pruning threshold.

Keep 16K as the project baseline. It passed the full E01 evaluator and all E06 Compose checks in this round. The 24K window remains useful to test on tasks with demonstrable context pressure. E06 shows that a faster compile and green unit tests can still leave broken behavior on the device.

## More frequent pruning on E06 Compose

With context fixed at 16K, T4 was rerun with a one-character minimum savings threshold. This asks the existing pruning algorithm to remove eligible stale results as soon as any text would be saved. The model, fixture, build sandbox, temperature and quality gates were the same as in the 16K control.

| Minimum savings | Independent tests | Time | Model calls | Prompt tokens | Prompt processing | Stale output removed |
|---|---|---:|---:|---:|---:|---:|
| 2,000 chars | 38/38 unit, 5/5 UI | 224.4 s | 9 | 64,893 | 80.6 s | 0 |
| 1 char | 38/38 unit, 5/5 UI | 571.9 s | 26 | 210,641 | 303.4 s | 14,901 chars |

The aggressive arm spent a second coder attempt resolving a Compose reference error. Both runs reached the same quality gate. Removing 14.9k characters from the transcript still coincided with more requests, more evaluated prompt tokens and longer completion. A single pair cannot isolate the effect of pruning from run-to-run variation. Keep the existing build threshold.

## Hybrid Qwen candidate

The installed tag `qwen4:35b-a3b-q4_K_M` has digest `2590105c1e3f`. Ollama identifies its Q4_K_M GGUF as `qwen4exp` with 56.4B total parameters, 41 blocks, 256 experts and 8 selected experts. The local artifact is 36,981,025,364 bytes. The parameter count comes from server metadata. The name alone does not identify this artifact as a 35B model. Ollama advertises native tools and thinking.

The first check used Ollama's automatic placement with 16K context, temperature 0 and thinking off. Linux telemetry showed 32,004 MiB total RAM, 30,387 MiB available, and zero used swap before loading. `nvidia-smi` reported 11,264 MiB total VRAM and zero used at that point. Ollama reports the overall CPU/GPU split. Host telemetry measures overall GPU and RAM usage. These measurements do not identify individual expert tensors or the KV cache's placement.

The cold 128-token probe timed out after 180 s without a complete response. The journal showed the runner loaded roughly two minutes into that request, using the Vulkan backend. Driver usage peaked at 10,724 MiB during the probe. Immediately afterwards `ollama ps` still reported the 16K runner loaded with a 60% CPU / 40% GPU split and a 23 GB size. The driver showed 10,725 MiB in use and swap remained unused. Generation speed was unmeasured in the cold run.

The warm probe generated 32 tokens in 49.641 s (**0.645 tokens/s**). Ollama reported 1 ms model load time and 336 ms to evaluate the 41-token input. The warm runner still reported 16,384 context tokens, 23.68 GB overall and 9.55 GB allocated to VRAM in the Ollama API. The measured generation rate was below the proposed 12–20 tokens/s for this tag and placement.

| Argali scenario at 16K | Result with a 90 s request timeout | Task time | Output speed on completed requests |
|---|---|---:|---:|
| T06 search | First model request timed out before a tool call | 90.0 s | Unmeasured |
| C01 Python repair | Passed all three independent tests with the original test file | 156.2 s | 9.15 tokens/s |
| C02 JavaScript refactor | Timed out after reading the modules, before editing the shared interface | 131.6 s | 12.21 tokens/s |

C01 used native tools and proved that the model can make and verify an actual repair. Gemma's earlier 16K C01 run passed in 37.6 s. The Qwen run took 4.2 times as long on this fixture. The Qwen generation rate varied substantially between completed requests on the coding tasks and the short warm probe. The driver's peak during the warm suite reached 10,788 of 11,264 MiB. Host telemetry showed no used swap. The request timeouts leave quality on T06 and C02 unmeasured under this budget.

C02 was replayed with the per-request limit raised from 90 to 240 seconds. The eight-minute task budget, 16K context, fixture and sampler settings stayed fixed. The replay hit the overall budget with no source edits. It made nine model requests, repeatedly reread three callers, and passed one of two independent tests with the original sources. It evaluated 45,587 prompt tokens in 398.6 s, about 83% of task elapsed time, and generated at 15.87 tokens/s across completed requests. Host telemetry peaked at 10,782 MiB with no used swap. This setup achieved output speed within the proposed range on this workload while spending most of the task on prompt evaluation. The current Qwen artifact earns no change in coder or fallback roles.

## Flash Attention and KV-cache precision

The Linux service was at Ollama 0.40.22 and had no explicit Flash Attention or KV-cache settings. The GPU was idle before the experiment. The three arms use isolated, sequential Ollama instances of the same version, bound to loopback and reached through SSH. Each instance uses a temporary model catalog pointing at the installed Gemma files. All requests fix `gemma4:12b`, 16,384 context tokens, temperature 0, seed 42 and thinking off.

The first arm requests Flash Attention off and an `f16` cache. The second requests Flash Attention on with the same cache. The third keeps Flash Attention on and requests a `q8_0` cache. Ollama documents the server settings and the Flash Attention prerequisite for quantized KV cache. The loader logs show which settings the runner actually used. Each arm warms once, processes two long prompts containing the same C02 source modules, and runs the C01 Python repair through argali with an independent test check. GPU memory is sampled with `nvidia-smi`. [Ollama runtime settings](https://docs.ollama.com/faq#how-can-i-set-the-quantization-type-for-the-kv-cache)

The current Gemma digest is `e11a9fdb65ad`, compared with `6114515d63c1` in the earlier context experiments. Interpret the current profiles as a comparison on Ollama 0.40.22 and the current artifact.

The `off/f16` loader confirmed Flash Attention disabled and a 640 MiB GPU KV buffer for the main context. It returned HTTP 500 during warm-up after Vulkan could not reserve a 1,314,918,416-byte compute buffer. The driver sampled a peak of 10,143 MiB before the failure. This arm never reached the task checks. The first launcher also encountered address reuse on its shared port before opening either Flash Attention variant. Both affected launches were retried with distinct ports. Their initial output is retained as harness evidence.

The next launch confirmed Flash Attention enabled in both profiles. The main model's two GPU KV buffers totaled **896 MiB with f16** and **476 MiB with q8_0**. The runner logs reported both K and V changing to q8_0 for the main model. The short warm-up loaded the model fully on GPU in both profiles. At that stage the driver peaked at 9,216 and 8,836 MiB, respectively. The first long prompt in each profile timed out at 120 s after processing about 85% of the input. The initial 1,024-token batch took 74–76 s, so those runs establish allocation, not comparable completed-prompt throughput. The next launch gives the long warm-up its own budget and measures the subsequent prompts.

| Effective settings | Main GPU KV cache | Peak GPU usage | First long warm-up | Warm prompt evaluation | C01 independent judge |
|---|---:|---:|---:|---:|---|
| Flash on, f16 | 896 MiB | 9,253 MiB | 136.46 s | 61.48 s / 61.50 s | 3/3 in 35.63 s |
| Flash on, q8_0 | 476 MiB | 8,845 MiB | 136.77 s | 61.77 s / 61.78 s | 3/3 in 36.07 s |

Both profiles identified the four consumer functions in both warm prompts. Each measured prompt used 10,793 input tokens and produced 42 output tokens. Evaluating those output tokens took about 1.35 s with f16 and 1.26 s with q8_0. Both C01 runs preserved the original test file. Both runners shut down when their SSH sessions closed.

The q8_0 profile saved 420 MiB in the main KV buffers and 408 MiB at the driver peak. Warm prompt evaluation and C01 elapsed time stayed within 1.3% across profiles in this round. This is evidence for a memory saving on this GPU, model digest and Ollama version. The small run set leaves broader quality and speed comparisons open. The benchmark used temporary instances, so the production service still follows its original settings.

Raw results are in the ignored `bench-runs/ollama-autotune/` directory.

## Gemma 4 Developer Agent Paper Track review (December 15)

Kaggle awarded Overall Best Paper to Harsh Patel, Best New Resource to Elias Shieh, and Best New Application to RT-SWE-Bench (GiG). The numbers below come from the authors' experiments. The experiments proposed for argali are pending. [Official winners](https://www.kaggle.com/competitions/gemma-4-developer-agent-paper/hackathon-winners)

| Winner | Finding | Experiment for argali |
|---|---|---|
| Small Coding Agents Fail at the Edit, Not the Search | On 100 Python tasks, Gemma 4 E4B produced at least one passing candidate on 57% of single-site fixes and 18% of multi-site fixes. With a pool averaging about 51 candidates per task, test-based selection lifted the paired baseline from 23 to 30 solved. Small-data LoRA did not improve edit correctness in this setup. [Paper](https://www.kaggle.com/competitions/gemma-4-developer-agent-paper/writeups/new-writeup-1794341777277) | Use existing traces to count runs that find the relevant code, attempt all required edits, and pass the independent judge. A/B test a short list of affected interfaces and callers on C02, which requires full reads by contract. Confirm on a held-out multi-file repair. In a separate experiment, try one fresh, targeted edit retry from the same workspace snapshot on repeatable failures such as E06 T3. Reuse `edit_file` and the existing budgets. Choose a candidate with a reproducible failing check and regression tests, then grade it independently. |
| CompactFork | The authors restored 277 pre-compaction states of a Gemma 4 31B agent. For states with work still pending, retaining full history in a larger window improved the resolution rate by 3.2 percentage points. The comparison changed both the compaction policy and the window. [Paper](https://www.kaggle.com/competitions/gemma-4-developer-agent-paper/writeups/new-writeup-1794212468838) | In an isolated benchmark, save the workspace, conversation and remaining budget before compaction. Replay C02 from that state at 16K with today's policy and with a compact record of required changes, edited files and unresolved checks. Keep both arms within the same token budget. Compare verdicts, repeated reads, prompt evaluation time and elapsed time. This reuses the replay method on our hardware. |
| RT-SWE-Bench | A functional suite could stay green while a tested C++ real-time path still allocated heap memory. Reporting the allocation check to Gemma 4 31B after each attempt increased reported fixes from 22% to 40%. [Paper](https://www.kaggle.com/competitions/gemma-4-developer-agent-paper/writeups/new-writeup-1793820997310) · [Benchmark](https://github.com/andreas-loeffler/rt-swe-bench) | Compare ordinary build/test output with one concise behavioral diagnostic supplied during repair. Use the known E06 T3 blocking case or a device smoke check for T4, and keep the full independent judge outside the model session. For cross-stack validation, try a small C++ fixture with a separate allocation check in addition to functional tests. |

Keep the planned `f16` versus `q8_0` quality check first. Use its reports to distinguish model, tool and environment failures. With the runtime profile fixed, test the smaller prompt and the changes above one at a time with the same model digest, permissions and time limit. Repeat borderline results on the single GTX 1080 Ti and keep the fresh `/build` acceptance run on the roadmap. For each change, record independent passes, total task time, and prompt processing time. When testing edit retries, also record whether a passing candidate existed and whether the visible checks selected it. Prioritize scoped edits and actionable check output before testing larger retrieval systems or training adapters.
