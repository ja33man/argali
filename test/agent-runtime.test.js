import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OllamaAgent, buildSystemPrompt } from '../src/agent.js';
import { StreamFilter } from '../src/stream-filter.js';
import { parseTextToolCalls } from '../src/text-tool-calls.js';

const TOOL_NAMES = new Set(['read_file', 'write_file', 'list_files']);

/** A client stub that streams scripted responses through onText like Ollama. */
function scriptedClient(responses) {
  const requests = [];
  return {
    requests,
    async chat(request) {
      requests.push({ ...request, messages: [...request.messages] });
      const next = responses[Math.min(requests.length - 1, responses.length - 1)];
      const response = typeof next === 'function' ? next(request) : next;
      for (const chunk of response.chunks ?? []) request.onText?.(chunk);
      const content = response.content ?? (response.chunks ?? []).join('');
      return {
        role: 'assistant',
        content,
        ...(response.tool_calls ? { tool_calls: response.tool_calls } : {}),
      };
    },
  };
}

const okTools = (log = []) => ({
  async execute(name, args) {
    log.push({ name, args });
    return { ok: true, content: `result of ${name}` };
  },
});

describe('StreamFilter', () => {
  it('streams prose live and holds back text-encoded tool calls', () => {
    const shown = [];
    const filter = new StreamFilter({ onText: (text) => shown.push(text) });
    filter.push('Let me check.\n');
    filter.push('``');
    filter.push('`json\n{"name":"read_file","arguments":{"path":"a"}}\n```');
    filter.discard();
    assert.equal(shown.join(''), 'Let me check.\n');
  });

  it('flushes held content when it was not a tool call', () => {
    const shown = [];
    const filter = new StreamFilter({ onText: (text) => shown.push(text) });
    filter.push('{"answer": 42}');
    assert.equal(shown.join(''), '');
    filter.flush();
    assert.equal(shown.join(''), '{"answer": 42}');
  });

  it('routes inline <think> blocks away from the user', () => {
    const shown = [];
    const thoughts = [];
    const filter = new StreamFilter({
      onText: (text) => shown.push(text),
      onThinking: (text) => thoughts.push(text),
    });
    filter.push('<thi');
    filter.push('nk>secret plan</th');
    filter.push('ink>\nHello!');
    filter.flush();
    assert.equal(shown.join(''), 'Hello!');
    assert.equal(thoughts.join(''), 'secret plan');
  });
});

describe('parseTextToolCalls', () => {
  it('parses Hermes-style <tool_call> blocks', () => {
    const calls = parseTextToolCalls(
      '<tool_call>\n{"name": "read_file", "arguments": {"path": "x.py"}}\n</tool_call>',
      TOOL_NAMES,
    );
    assert.deepEqual(calls, [{ function: { name: 'read_file', arguments: { path: 'x.py' } } }]);
  });

  it('ignores reasoning in <think> before a JSON tool call', () => {
    const calls = parseTextToolCalls(
      '<think>I should read it</think>{"name":"list_files","arguments":{}}',
      TOOL_NAMES,
    );
    assert.equal(calls[0].function.name, 'list_files');
  });
});

describe('OllamaAgent runtime', () => {
  it('streams the final answer live without duplicating it', async () => {
    const client = scriptedClient([{ chunks: ['Hel', 'lo ', 'world'] }]);
    const shown = [];
    const answer = await new OllamaAgent({ client, tools: okTools() }).run('hi', {
      onText: (text) => shown.push(text),
    });
    assert.equal(answer, 'Hello world');
    assert.equal(shown.join(''), 'Hello world');
  });

  it('never shows a streamed text tool call to the user', async () => {
    const log = [];
    const client = scriptedClient([
      { chunks: ['{"name":"read_file",', '"arguments":{"path":"a.txt"}}'] },
      { chunks: ['The file says hi.'] },
    ]);
    const shown = [];
    const answer = await new OllamaAgent({ client, tools: okTools(log) }).run('read a.txt', {
      onText: (text) => shown.push(text),
    });
    assert.equal(answer, 'The file says hi.');
    assert.equal(shown.join(''), 'The file says hi.');
    assert.deepEqual(log, [{ name: 'read_file', args: { path: 'a.txt' } }]);
  });

  it('returns legitimate JSON the user asked for', async () => {
    const client = scriptedClient([{ chunks: ['{"name": "Alice", "age": 30}'] }]);
    const shown = [];
    const answer = await new OllamaAgent({ client, tools: okTools() }).run('Return JSON', {
      onText: (text) => shown.push(text),
    });
    assert.equal(answer, '{"name": "Alice", "age": 30}');
    assert.equal(shown.join(''), answer);
  });

  it('keeps tool calls visible in history even when the model also wrote prose', async () => {
    const client = scriptedClient([
      { chunks: ['Let me look.'], tool_calls: [{ function: { name: 'list_files', arguments: {} } }] },
      { content: 'done' },
    ]);
    const shown = [];
    await new OllamaAgent({ client, tools: okTools() }).run('look', { onText: (t) => shown.push(t) });
    const assistant = client.requests[1].messages.find((m) => m.role === 'assistant');
    assert.equal(assistant.content, '');
    assert.equal(assistant.tool_calls.length, 1);
    assert.equal(shown.join(''), 'Let me look.done');
  });

  it('associates tool results with native call ids', async () => {
    const client = scriptedClient([
      {
        content: '',
        tool_calls: [
          { id: 'call_1', function: { name: 'read_file', arguments: { path: 'a' } } },
          { id: 'call_2', function: { name: 'read_file', arguments: { path: 'b' } } },
        ],
      },
      { content: 'done' },
    ]);
    await new OllamaAgent({ client, tools: okTools() }).run('read both');
    const toolMessages = client.requests[1].messages.filter((m) => m.role === 'tool');
    assert.deepEqual(toolMessages.map((m) => m.tool_call_id), ['call_1', 'call_2']);
  });

  it('refuses identical repeated calls and then stops with a summary', async () => {
    const log = [];
    const loopCall = {
      content: '',
      tool_calls: [{ function: { name: 'read_file', arguments: { path: 'same.txt' } } }],
    };
    const client = scriptedClient([
      loopCall, loopCall, loopCall, loopCall, loopCall,
      (request) => {
        assert.equal(request.tools, undefined, 'summary request must not offer tools');
        return { content: 'I kept reading the same file; nothing else was done.' };
      },
    ]);
    const events = [];
    const answer = await new OllamaAgent({ client, tools: okTools(log), maxToolRounds: 20 }).run(
      'loop',
      { onEvent: (event) => events.push(event.type) },
    );
    assert.equal(log.length, 3, 'only the first three identical calls execute');
    assert.match(answer, /repeated tool-call loop/u);
    assert.match(answer, /nothing else was done/u);
    assert.ok(events.includes('loop_warning'));
  });

  it('allows re-running the same command after a successful edit', async () => {
    const log = [];
    const test = { content: '', tool_calls: [{ function: { name: 'run_command', arguments: { command: 'pytest' } } }] };
    const edit = { content: '', tool_calls: [{ function: { name: 'edit_file', arguments: { path: 'a', old_string: 'x', new_string: 'y' } } }] };
    const client = scriptedClient([test, test, test, edit, test, { content: 'fixed' }]);
    await new OllamaAgent({ client, tools: okTools(log), maxToolRounds: 20 }).run('fix tests');
    assert.equal(log.filter((call) => call.name === 'run_command').length, 4);
  });

  it('summarizes instead of crashing when the tool budget is exhausted', async () => {
    const call = (n) => ({
      content: '',
      tool_calls: [{ function: { name: 'read_file', arguments: { path: `f${n}` } } }],
    });
    const client = scriptedClient([call(1), call(2), call(3), { content: 'Partial progress.' }]);
    const agent = new OllamaAgent({ client, tools: okTools(), maxToolRounds: 2 });
    const answer = await agent.run('work');
    assert.match(answer, /^\[Maximum tool-call rounds reached \(2\)\]\nPartial progress\.$/u);
    // Transcript stays valid: every assistant tool call has a tool response.
    const last = client.requests.at(-1).messages;
    assert.equal(last.at(-2).role, 'tool');
  });

  it('keeps an interrupted turn in history for follow-up questions', async () => {
    const client = {
      async chat() {
        throw new Error('connection reset');
      },
    };
    const agent = new OllamaAgent({ client, tools: okTools() });
    await assert.rejects(agent.run('do the thing'), /connection reset/u);
    assert.equal(agent.history[0].content, 'do the thing');
    assert.match(agent.history.at(-1).content, /interrupted/u);
  });

  it('stops before the next model request when cancelled', async () => {
    const controller = new AbortController();
    const client = scriptedClient([
      () => {
        controller.abort();
        return { content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'a' } } }] };
      },
      { content: 'should not be reached' },
    ]);
    const log = [];
    await assert.rejects(
      new OllamaAgent({ client, tools: okTools(log) }).run('go', { signal: controller.signal }),
      /cancelled/u,
    );
    assert.equal(log.length, 0);
    assert.equal(client.requests.length, 1);
  });

  it('compacts old tool output when the context budget is exceeded', async () => {
    const big = 'x'.repeat(20_000);
    const tools = { execute: async () => ({ ok: true, content: big }) };
    const read = (n) => ({ content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: `f${n}` } } }] });
    const client = scriptedClient([read(1), read(2), read(3), read(4), read(5), { content: 'ok' }]);
    const events = [];
    const agent = new OllamaAgent({ client, tools, contextWindow: 8192, maxToolRounds: 10 });
    await agent.run('read many', { onEvent: (event) => events.push(event) });
    const compactions = events.filter((event) => event.type === 'compacted');
    assert.ok(compactions.length > 0);
    const finalMessages = client.requests.at(-1).messages;
    assert.ok(finalMessages.some((m) => m.role === 'tool' && /trimmed to save context/u.test(m.content)));
    // The most recent tool result is capped to fit, never replaced by a stub.
    assert.match(finalMessages.at(-1).content, /omitted to fit the context window/u);
    assert.doesNotMatch(finalMessages.at(-1).content, /older tool output trimmed/u);
  });

  it('compacts with headroom so the next steps only append (prompt cache stays valid)', async () => {
    const medium = 'y'.repeat(3_000);
    const tools = { execute: async () => ({ ok: true, content: medium }) };
    const read = (n) => ({ content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: `g${n}` } } }] });
    const client = scriptedClient([...Array.from({ length: 12 }, (_, i) => read(i)), { content: 'ok' }]);
    const events = [];
    const agent = new OllamaAgent({ client, tools, contextWindow: 8192, maxToolRounds: 20 });
    await agent.run('read many', { onEvent: (event) => events.push(event) });
    const compactions = events.filter((event) => event.type === 'compacted');
    assert.ok(compactions.length > 0);
    for (const item of compactions) assert.ok(item.after <= item.budget * 0.75 + 1, `compacted to ${item.after} of ${item.budget}`);
    // Far fewer compactions than steps: most steps leave earlier messages untouched.
    assert.ok(compactions.length <= 6, `${compactions.length} compactions in 13 steps`);
  });

  it('keeps earlier user facts when large reads in the current turn overflow the window (T19)', async () => {
    const big = (label) => `${'filler line\n'.repeat(1500)}LAST LINE OF ${label}`;
    const files = { 'big1.txt': big('ONE'), 'big2.txt': big('TWO'), 'big3.txt': big('THREE') };
    const tools = { execute: async (_name, args) => ({ ok: true, content: files[args.path] }) };
    const read = (path) => ({ content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path } } }] });
    const client = scriptedClient([
      { content: 'Noted.' },
      read('big1.txt'), read('big2.txt'), read('big3.txt'),
      { content: 'ONE, TWO, THREE' },
      { content: 'blue-otter' },
    ]);
    const agent = new OllamaAgent({ client, tools, contextWindow: 8192 });
    await agent.run('Remember: the deployment hint is blue-otter.');
    await agent.run('Read big1.txt, big2.txt and big3.txt and tell me the last line of each.');
    const lastRequestOfTurn2 = client.requests[4].messages;
    assert.ok(lastRequestOfTurn2.some((m) => m.role === 'user' && /blue-otter/u.test(m.content)), 'hint kept');
    assert.ok(lastRequestOfTurn2.some((m) => /Read big1\.txt/u.test(m.content ?? '')), 'current question kept');
    // Last lines survive trimming because trimming keeps head and tail.
    for (const label of ['ONE', 'TWO', 'THREE']) {
      assert.ok(lastRequestOfTurn2.some((m) => m.role === 'tool' && m.content.includes(`LAST LINE OF ${label}`)), label);
    }
    const chars = lastRequestOfTurn2.reduce((sum, m) => sum + (m.content?.length ?? 0), 0);
    assert.ok(chars / 3.5 < 8192 * 0.75, `prompt fits the window (${chars} chars)`);
  });

  it('hides a tool call embedded after prose, does not execute it, and asks for a proper call', async () => {
    const log = [];
    const client = scriptedClient([
      { chunks: ['Let me look at the file.\n\n', '{"name": "read_file", "arguments": {"path": "src/calc.py"}}'] },
      { content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'src/calc.py' } } }] },
      { chunks: ['The file defines add.'] },
    ]);
    const shown = [];
    const events = [];
    const answer = await new OllamaAgent({ client, tools: okTools(log) }).run('what is in calc?', {
      onText: (t) => shown.push(t),
      onEvent: (e) => events.push(e.type),
    });
    assert.equal(answer, 'The file defines add.');
    assert.doesNotMatch(shown.join(''), /"name"/u);
    assert.ok(events.includes('format_correction'));
    assert.equal(log.length, 1, 'executed once, only via the native call');
    assert.match(client.requests[1].messages.at(-1).content, /NOT executed/u);
  });

  it('gives up correcting after two attempts and returns the prose only', async () => {
    const embedded = { chunks: ['Here is my plan.\n', '{"name": "read_file", "arguments": {"path": "x"}}'] };
    const log = [];
    const client = scriptedClient([embedded, embedded, embedded]);
    const answer = await new OllamaAgent({ client, tools: okTools(log) }).run('go');
    assert.equal(answer, 'Here is my plan.');
    assert.equal(log.length, 0);
    assert.equal(client.requests.length, 3);
  });

  it('reports when Ollama says the prompt nearly filled the context window', async () => {
    const client = {
      async chat() {
        const result = { role: 'assistant', content: 'ok' };
        Object.defineProperty(result, 'stats', { value: { promptTokens: 8100 } });
        return result;
      },
    };
    const events = [];
    await new OllamaAgent({ client, tools: okTools(), contextWindow: 8192 }).run('hi', {
      onEvent: (e) => events.push(e.type),
    });
    assert.ok(events.includes('context_overflow'));
  });

  it('includes environment and project instructions in the system prompt', () => {
    const prompt = buildSystemPrompt({
      environment: { 'Working directory': '/w', OS: 'darwin' },
      projectInstructions: 'Always use pytest.',
    });
    assert.match(prompt, /- Working directory: \/w/u);
    assert.match(prompt, /Always use pytest\./u);
  });
});
