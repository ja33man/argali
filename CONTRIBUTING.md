# Contributing

Thanks for helping. A few ground rules keep this project useful:

- **No runtime dependencies.** Everything ships as plain Node.js (20+) ESM. If you need a parser or protocol client, write the small subset that is needed and test it.
- **Every behaviour change has a test.** `npm test` runs offline against stubbed Ollama responses. Add a case next to the existing ones (`test/agent.test.js` for the loop, `test/features.test.js` for tools, MCP, settings and input handling).
- **Model behaviour is judged by evidence.** If a change is meant to make a model more reliable, show it with `npm run bench` (live scenarios in `bench/scenarios.js`). The checks look at files and command output, not at what the model says.
- **Safety properties are not negotiable.** Workspace confinement, approvals with diffs, the sandbox and the trust rules for project settings stay on. There is no auto-approve-everything mode.

## Workflow

```sh
npm test                                        # all tests
node --test --test-name-pattern="MCP" test/features.test.js
OLLAMA_HOST=my-gpu-box npm run bench -- --models qwen3:8b --scenarios T05,T15
```

Before opening a pull request, run `npm test` and try the change in a real session: `node bin/argali.js -m <model>`.

## Reporting model quirks

Tool-calling problems are often template-specific. Please include the model tag, the Ollama version (`/about`), the output of `ollama show <tag> --template` and, if possible, a failing bench scenario.
