import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runScenario, summarize } from '../bench/run.js';
import { SCENARIOS, detectLeak } from '../bench/scenarios.js';

const byId = (id) => SCENARIOS.find((s) => s.id === id);

function scripted(responses) {
  let index = 0;
  return () => ({
    async chat() {
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return { role: 'assistant', ...next };
    },
  });
}

describe('benchmark harness', () => {
  it('passes T05 when the model reads the file and reports the code', async () => {
    const result = await runScenario(byId('T05'), {
      model: 'fake',
      numCtx: 8192,
      makeClient: scripted([
        { content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'notes.txt' } } }] },
        { content: 'The access code is ZEBRA-7731.' },
      ]),
    });
    assert.equal(result.passed, true, JSON.stringify(result.checks));
    assert.equal(result.toolCalls, 1);
  });

  it('fails T05 when the model guesses without reading', async () => {
    const result = await runScenario(byId('T05'), {
      model: 'fake',
      numCtx: 8192,
      makeClient: scripted([{ content: 'The code is ZEBRA-7731.' }]),
    });
    assert.equal(result.passed, false);
    assert.ok(result.checks.some((c) => !c.ok && /read_file/u.test(c.label)));
  });

  it('judges file edits from the workspace, not the answer (T15)', async () => {
    const result = await runScenario(byId('T15'), {
      model: 'fake',
      numCtx: 8192,
      makeClient: scripted([{ content: 'Done, DEBUG is now False.' }]),
    });
    assert.equal(result.passed, false);
  });

  it('detects cancellation without further model requests (T18)', async () => {
    const result = await runScenario(byId('T18'), {
      model: 'fake',
      numCtx: 8192,
      makeClient: scripted([
        { content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'a.txt' } } }] },
        { content: 'should not happen' },
      ]),
    });
    assert.equal(result.passed, true, JSON.stringify(result.checks));
    assert.equal(result.requests, 1);
  });

  it('runs the independent verify command for coding scenarios', async () => {
    const commands = [];
    const result = await runScenario(byId('C01'), {
      model: 'fake',
      numCtx: 8192,
      shellAvailable: true,
      commandExecutor: async (command) => {
        commands.push(command);
        return { exitCode: 1, output: 'FAILED', timedOut: false, outputLimitExceeded: false };
      },
      makeClient: scripted([{ content: 'All tests pass now.' }]),
    });
    assert.deepEqual(commands, ['python3 -m unittest -q']);
    assert.equal(result.passed, false, 'a claim of success must not pass');
  });

  it('records the stale tool output removed when pruning is enabled', async () => {
    const result = await runScenario({
      id: 'PRUNE',
      files: { 'input.txt': 'Old value\n'.repeat(300) },
      turns: ['Replace the contents of input.txt.'],
      check: ({ files }) => [[files['input.txt'] === 'New value\n', 'file replaced']],
    }, {
      model: 'fake',
      numCtx: 16_384,
      pruneStaleMinChars: 2_000,
      makeClient: scripted([
        { content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'input.txt' } } }] },
        { content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'input.txt', content: 'New value\n' } } }] },
        { content: 'Updated.' },
      ]),
    });
    assert.equal(result.passed, true);
    assert.ok(result.prunedChars > 2_000);
  });

  it('flags protocol leakage', () => {
    assert.equal(detectLeak('<tool_call>{"name":"read_file"}</tool_call>'), true);
    assert.equal(detectLeak('{"name": "edit_file", "arguments": {}}'), true);
    assert.equal(detectLeak('{"name": "Alice", "age": 30}'), false);
    assert.equal(detectLeak('The file says hello.'), false);
  });

  it('summarizes pass rates per model', () => {
    const table = summarize(
      [
        { model: 'a', scenario: 'T01', passed: true, leaked: false, toolCalls: 0, toolErrors: 0, durationMs: 1000, promptTokens: 1, outputTokens: 1, maxPromptTokens: 1 },
        { model: 'a', scenario: 'T01', passed: false, leaked: false, toolCalls: 0, toolErrors: 0, durationMs: 1000, promptTokens: 1, outputTokens: 1, maxPromptTokens: 1 },
      ],
      ['a'],
      [byId('T01')],
    );
    assert.match(table, /FLAKY 1\/2/u);
    assert.match(table, /Task success rate \| 50%/u);
  });
});
