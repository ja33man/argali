# Addendum: the three models that never called a tool

In the [main matrix](../build-matrix-2026-12-11/README.md), mistral-nemo:12b, glm4:9b and deepseek-coder-v2:16b-lite failed every task without changing a single file. They wrote code in their answers and said they were done.

argali now catches this. A build run that tries to finish without any tool call gets one reminder that code in an answer changes nothing. If the model still calls no tool, the run switches to the text tool protocol (`<tool_call>` blocks described in the system prompt), and that model keeps the text protocol for its later runs. There are at most two reminders per run, so it cannot loop.

The same three models were run again on the same tasks, with the same harness and settings.

| Model | Tool calls (before → after) | T1 | T3 | T4 | Main error after the change |
|---|---|---|---|---|---|
| mistral-nemo:12b | 3 → 40 | does not compile | 30/33 | does not compile | Kotlin type and destructuring errors; T3 came close |
| glm4:9b | 0 → 6 | does not compile | does not compile | does not compile | `@JvmInline` on a class that is not a value class |
| deepseek-coder-v2:16b-lite | 0 → 17 | does not compile | does not compile | does not compile | `compareTo` called on `Position`, which has none |

**Result.** The reminder works: all three models now write files and run the tests. But they still pass 0 of 3 tasks, because their Kotlin does not compile. Not calling tools was the first problem of these models, not the only one. The main matrix is unchanged.

**One run was discarded.** The first T3 run of mistral-nemo was stopped while the project was being renamed. Otherwise its build files would have been written under the old folder name and read under the new one. It was run again; `harness.log` shows both.
