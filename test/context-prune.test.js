import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pruneStaleResults, staleResults } from '../src/context-prune.js';
import { OllamaAgent } from '../src/agent.js';

const big = (label) => `${label}\n${'x'.repeat(600)}`;
const call = (name, args) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] });
const result = (name, content) => ({ role: 'tool', tool_name: name, content });

describe('stale tool results', () => {
  it('hides a read of a file that was edited later, and an earlier test run except its errors', () => {
    const messages = [
      { role: 'system', content: 's' },
      { role: 'user', content: 'fix it' },
      call('read_file', { path: 'Board.kt' }), result('read_file', big('old Board.kt')),
      call('run_command', { command: './gradlew test' }), result('run_command', `e: Board.kt:3:1 Unresolved reference 'x'\n${'log '.repeat(200)}`),
      call('edit_file', { path: 'Board.kt', old_string: 'a', new_string: 'b' }), result('edit_file', 'Edited Board.kt'),
      call('run_command', { command: './gradlew test' }), result('run_command', big('BUILD SUCCESSFUL')),
    ];
    const replaced = staleResults(messages);
    assert.match(replaced.get(3), /Board\.kt was changed after this read/u);
    assert.match(replaced.get(5), /ran again later[\s\S]*Unresolved reference 'x'/u);
    assert.equal(replaced.has(9), false); // the last result stays
  });

  it('keeps a read when the later edit failed, and prunes only when enough would be saved', () => {
    const messages = [
      { role: 'system', content: 's' },
      call('read_file', { path: 'A.kt' }), result('read_file', big('A')),
      call('edit_file', { path: 'A.kt' }), result('edit_file', 'Tool edit_file failed: old_string was not found'),
      call('read_file', { path: 'B.kt' }), result('read_file', big('B')),
    ];
    assert.equal(staleResults(messages).size, 0);
    const repeated = [
      { role: 'system', content: 's' },
      call('read_file', { path: 'A.kt' }), result('read_file', big('A1')),
      call('read_file', { path: 'A.kt' }), result('read_file', big('A2')),
    ];
    assert.equal(pruneStaleResults(structuredClone(repeated), { minChars: 5_000 }), 0);
    const copy = structuredClone(repeated);
    assert.ok(pruneStaleResults(copy, { minChars: 100 }) > 500);
    assert.match(copy[2].content, /read again later/u);
    assert.match(copy[4].content, /A2/u);
  });

  it('works on text-mode transcripts', () => {
    const messages = [
      { role: 'system', content: 's' },
      { role: 'assistant', content: '<tool_call>{"name": "read_file", "arguments": {"path": "A.kt"}}</tool_call>' },
      { role: 'user', content: `[Tool result: read_file]\n${big('A')}` },
      { role: 'assistant', content: '<tool_call>{"name": "write_file", "arguments": {"path": "A.kt", "content": "y"}}</tool_call>' },
      { role: 'user', content: '[Tool result: write_file]\nWrote A.kt' },
    ];
    assert.match(staleResults(messages).get(2), /^\[Tool result: read_file\]\n\[outdated: A\.kt was changed/u);
  });

  it('the agent sends the pruned history once pruneStale is on', async () => {
    const requests = [];
    const steps = [
      { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'A.kt' } } }] },
      { role: 'assistant', content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'A.kt', content: 'new' } } }] },
      { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'B.kt' } } }] },
      { role: 'assistant', content: 'done' },
    ];
    const client = { async chat(request) { requests.push(structuredClone(request.messages)); return steps[requests.length - 1]; } };
    const tools = { schemas: [], async execute(name) { return { ok: true, content: name === 'read_file' ? 'z'.repeat(3_000) : 'Wrote A.kt' }; } };
    const agent = new OllamaAgent({ client, tools, pruneStale: 1_000 });
    await agent.run('go');
    const last = requests.at(-1);
    assert.ok(last.some((message) => /A\.kt was changed after this read/u.test(message.content)));
    assert.equal(last.filter((message) => message.content === 'z'.repeat(3_000)).length, 1); // B.kt stays
  });
});
