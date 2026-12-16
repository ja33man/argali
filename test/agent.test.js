import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OllamaAgent } from '../src/agent.js';

describe('OllamaAgent', () => {
  it('executes a tool and sends its result back before asking for a final answer', async () => {
    const requests = [];
    const client = {
      async chat(request) {
        requests.push(structuredClone({ messages: request.messages, tools: request.tools }));
        if (requests.length === 1) {
          return {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                function: {
                  name: 'read_file',
                  arguments: { path: 'README.md' },
                },
              },
            ],
          };
        }
        return { role: 'assistant', content: 'I read the file.' };
      },
    };
    const calls = [];
    const tools = {
      async execute(name, args) {
        calls.push({ name, args });
        return { ok: true, content: 'README contents' };
      },
    };
    const agent = new OllamaAgent({ client, tools });

    const answer = await agent.run('Read README.md');

    assert.equal(answer, 'I read the file.');
    assert.deepEqual(calls, [
      { name: 'read_file', args: { path: 'README.md' } },
    ]);
    assert.deepEqual(requests[1].messages.slice(-2), [
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            function: {
              name: 'read_file',
              arguments: { path: 'README.md' },
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_name: 'read_file',
        content: 'README contents',
      },
    ]);
  });

  it('accepts a strict text-encoded tool call and does not print it as an answer', async () => {
    const calls = [];
    let requestCount = 0;
    const client = {
      async chat() {
        requestCount += 1;
        if (requestCount === 1) {
          return {
            role: 'assistant',
            content: JSON.stringify({
              name: 'read_file',
              parameters: { path: 'README.md' },
            }),
          };
        }
        return { role: 'assistant', content: 'The file says hello.' };
      },
    };
    const tools = {
      async execute(name, args) {
        calls.push({ name, args });
        return { ok: true, content: 'hello' };
      },
    };
    const streamed = [];
    const agent = new OllamaAgent({ client, tools });

    const answer = await agent.run('Read the README', {
      onText: (text) => streamed.push(text),
    });

    assert.equal(answer, 'The file says hello.');
    assert.deepEqual(calls, [
      { name: 'read_file', args: { path: 'README.md' } },
    ]);
    assert.deepEqual(streamed, ['The file says hello.']);
  });

  it('accepts a strict JSON tool call inside a fenced code block', async () => {
    let executed = false;
    let requestCount = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content: '```json\n{"name":"list_files","arguments":{}}\n```',
            };
          }
          return { role: 'assistant', content: 'The workspace is empty.' };
        },
      },
      tools: {
        async execute(name, args) {
          executed = name === 'list_files' && Object.keys(args).length === 0;
          return { ok: true, content: '(empty directory)' };
        },
      },
    });

    const answer = await agent.run('List the workspace');

    assert.equal(executed, true);
    assert.equal(answer, 'The workspace is empty.');
  });

  it('accepts strict JSON tool calls inside unlabeled code fences', async () => {
    let executed = false;
    let requestCount = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content: '```\n{"name":"list_files","arguments":{}}\n```',
            };
          }
          return { role: 'assistant', content: 'The workspace is empty.' };
        },
      },
      tools: {
        async execute(name, args) {
          executed = name === 'list_files' && Object.keys(args).length === 0;
          return { ok: true, content: '(empty directory)' };
        },
      },
    });

    const answer = await agent.run('List the workspace');

    assert.equal(executed, true);
    assert.equal(answer, 'The workspace is empty.');
  });

  it('returns malformed fenced tool-call JSON to the model as a tool error', async () => {
    let requestCount = 0;
    let toolExecutionCount = 0;
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content:
                '```json\n{"name":"write_file","arguments":{"path":"safe.txt","content":"bad "quote"}}\n```',
            };
          }
          assert.equal(
            JSON.stringify(request.messages).includes('toolArgumentError'),
            false,
          );
          const toolResult = request.messages.findLast(
            (message) => message.role === 'tool',
          );
          assert.match(toolResult.content, /arguments are not valid JSON/u);
          return { role: 'assistant', content: 'I will retry with valid arguments.' };
        },
      },
      tools: {
        async execute() {
          toolExecutionCount += 1;
          return { ok: true, content: 'unexpected execution' };
        },
      },
    });

    await agent.run('Create safe.txt');

    assert.equal(toolExecutionCount, 0);
  });

  it('returns malformed raw tool-call JSON to the model without exposing it as an answer', async () => {
    let requestCount = 0;
    let toolExecutionCount = 0;
    const streamed = [];
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content:
                '{"name":"write_file","arguments":{"path":"safe.py","content":"print("quoted")"}}',
            };
          }
          const toolResult = request.messages.findLast(
            (message) => message.role === 'tool',
          );
          assert.match(toolResult.content, /arguments are not valid JSON/u);
          return { role: 'assistant', content: 'I will retry with valid arguments.' };
        },
      },
      tools: {
        async execute() {
          toolExecutionCount += 1;
          return { ok: true, content: 'unexpected execution' };
        },
      },
    });

    const answer = await agent.run('Create safe.py', {
      onText: (text) => streamed.push(text),
    });

    assert.equal(answer, 'I will retry with valid arguments.');
    assert.equal(requestCount, 2);
    assert.equal(toolExecutionCount, 0);
    assert.deepEqual(streamed, ['I will retry with valid arguments.']);
  });

  it('accepts multiple concatenated JSON tool calls and executes them in order', async () => {
    const calls = [];
    let requestCount = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content: [
                '{"name":"write_file","arguments":{"path":"a.txt","content":"a"}}',
                '{"name":"write_file","arguments":{"path":"b.txt","content":"b"}}',
              ].join('\n\n'),
            };
          }
          return { role: 'assistant', content: 'Both files were written.' };
        },
      },
      tools: {
        async execute(name, args) {
          calls.push({ name, args });
          return { ok: true, content: `Wrote ${args.path}` };
        },
      },
    });

    const answer = await agent.run('Create two files');

    assert.equal(answer, 'Both files were written.');
    assert.deepEqual(
      calls.map(({ args }) => args.path),
      ['a.txt', 'b.txt'],
    );
  });

  it('accepts a fenced JSON array of tool calls', async () => {
    const calls = [];
    let requestCount = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content: [
                '```json',
                '[',
                '{"name":"list_files","arguments":{}}',
                ',',
                '{"name":"read_file","arguments":{"path":"README.md"}}',
                ']',
                '```',
              ].join('\n'),
            };
          }
          return { role: 'assistant', content: 'Done.' };
        },
      },
      tools: {
        async execute(name, args) {
          calls.push({ name, args });
          return { ok: true, content: 'result' };
        },
      },
    });

    const answer = await agent.run('Inspect README');

    assert.equal(answer, 'Done.');
    assert.deepEqual(calls.map(({ name }) => name), ['list_files', 'read_file']);
  });

  it('accepts multiple separately fenced JSON tool calls', async () => {
    const calls = [];
    let requestCount = 0;
    const markdown = '# Usage\n\n```bash\npython -m task_manager list\n```\n';
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content: [
                `\`\`\`json\n${JSON.stringify({
                  name: 'write_file',
                  arguments: { path: 'README.md', content: markdown },
                })}\n\`\`\``,
                '```json\n{"name":"read_file","arguments":{"path":"README.md"}}\n```',
              ].join('\n'),
            };
          }
          return { role: 'assistant', content: 'Done.' };
        },
      },
      tools: {
        async execute(name, args) {
          calls.push({ name, args });
          return { ok: true, content: 'result' };
        },
      },
    });

    await agent.run('Inspect README');

    assert.deepEqual(calls.map(({ name }) => name), ['write_file', 'read_file']);
    assert.equal(calls[0].args.content, markdown);
  });

  it('executes strict tool calls in a JSON block surrounded by prose', async () => {
    let executed = false;
    let requestCount = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content: [
                'I will inspect the workspace first.',
                '```json',
                '[{"name":"list_files","arguments":{}}]',
                '```',
                'Then I will continue.',
              ].join('\n'),
            };
          }
          return { role: 'assistant', content: 'Done.' };
        },
      },
      tools: {
        async execute(name) {
          executed = name === 'list_files';
          return { ok: true, content: '(empty directory)' };
        },
      },
    });

    const answer = await agent.run('Inspect the workspace');

    assert.equal(executed, true);
    assert.equal(answer, 'Done.');
  });

  it('executes strict text tool calls returned alongside native tool calls', async () => {
    let requestCount = 0;
    const calls = [];
    const agent = new OllamaAgent({
      client: {
        async chat() {
          requestCount += 1;
          if (requestCount === 1) {
            return {
              role: 'assistant',
              content:
                '```json\n{"name":"write_file","arguments":{"path":"b.txt","content":"b"}}\n```',
              tool_calls: [
                {
                  function: {
                    name: 'write_file',
                    arguments: { path: 'a.txt', content: 'a' },
                  },
                },
              ],
            };
          }
          return { role: 'assistant', content: 'Both files are ready.' };
        },
      },
      tools: {
        async execute(name, args) {
          calls.push({ name, args });
          return { ok: true, content: `Wrote ${args.path}` };
        },
      },
    });

    const streamed = [];
    const answer = await agent.run('Create both files', {
      onText: (text) => streamed.push(text),
    });

    assert.equal(answer, 'Both files are ready.');
    assert.deepEqual(
      calls.map(({ args }) => args.path),
      ['a.txt', 'b.txt'],
    );
    assert.deepEqual(streamed, ['Both files are ready.']);
  });

  it('adds bounded local-model diagnostics after a failed command', async () => {
    let mainRound = 0;
    const feedbackRequests = [];
    const files = new Map([
      ['src/read.py', `def add(a, b): return a + b\n${'x'.repeat(700)}`],
    ]);
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          mainRound += 1;
          if (mainRound === 1) {
            return {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  function: {
                    name: 'write_file',
                    arguments: {
                      path: 'src/app.py',
                      content: 'def add(a, b): return a + b\n',
                    },
                  },
                },
              ],
            };
          }
          if (mainRound === 2) {
            return {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  function: {
                    name: 'read_file',
                    arguments: { path: 'src/read.py' },
                  },
                },
                {
                  function: {
                    name: 'run_command',
                    arguments: { command: 'pytest -q' },
                  },
                },
              ],
            };
          }

          const toolResult = request.messages.findLast(
            (message) => message.role === 'tool',
          );
          assert.match(toolResult.content, /Command exited with code 1/u);
          assert.match(toolResult.content, /Advisory feedback from qwen2\.5-coder:7b/u);
          assert.match(toolResult.content, /expected 2, got 3/u);
          return { role: 'assistant', content: 'I will fix the failing assertion.' };
        },
      },
      feedbackClient: {
        model: 'qwen2.5-coder:7b',
        async chat(request) {
          feedbackRequests.push(request);
          return {
            role: 'assistant',
            content: 'The test output says the result is 3 but expected 2.',
          };
        },
      },
      tools: {
        async execute(name, args) {
          if (name === 'write_file') {
            files.set(args.path, args.content);
            return { ok: true, content: `Wrote ${args.path}` };
          }
          if (name === 'read_file') {
            return { ok: true, content: files.get(args.path) };
          }
          if (name === 'run_command') {
            return {
              ok: false,
              content: [
                'Command exited with code 1\nAssertionError: expected 2, got 3',
                'x'.repeat(4_000),
                'OUTPUT_END',
              ].join('\n'),
            };
          }
          return { ok: false, content: `Unexpected tool ${name}` };
        },
      },
    });

    await agent.run('Write and test the function');

    assert.equal(feedbackRequests.length, 1);
    assert.equal(feedbackRequests[0].tools, undefined);
    const feedbackInput = JSON.parse(feedbackRequests[0].messages[1].content);
    assert.equal(feedbackInput.command, 'pytest -q');
    assert.match(feedbackInput.failedOutput, /AssertionError/u);
    assert.equal(feedbackInput.failedOutput.length, 1_000);
    assert.match(feedbackInput.failedOutput, /\.\.\.\[middle omitted\]\.\.\./u);
    assert.match(feedbackInput.failedOutput, /OUTPUT_END$/u);
    assert.deepEqual(
      feedbackInput.sourceSnippets.map(({ path }) => path),
      ['src/app.py', 'src/read.py'],
    );
    assert.match(feedbackInput.sourceSnippets[0].content, /def add/u);
    assert.match(feedbackInput.sourceSnippets[1].content, /def add/u);
    assert.equal(feedbackInput.sourceSnippets[1].content.length, 500);
  });

  it('does not call the feedback model when a command succeeds', async () => {
    let feedbackCalled = false;
    let mainRound = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          mainRound += 1;
          return mainRound === 1
            ? {
                role: 'assistant',
                content: '',
                tool_calls: [
                  {
                    function: {
                      name: 'run_command',
                      arguments: { command: 'pytest -q' },
                    },
                  },
                ],
              }
            : { role: 'assistant', content: 'Tests passed.' };
        },
      },
      feedbackClient: {
        async chat() {
          feedbackCalled = true;
          return { role: 'assistant', content: 'Unexpected feedback.' };
        },
      },
      tools: {
        execute: async () => ({ ok: true, content: 'Command exited with code 0' }),
      },
    });

    await agent.run('Run tests');

    assert.equal(feedbackCalled, false);
  });

  it('does not call the feedback model when shell permission is denied', async () => {
    let feedbackCalled = false;
    let mainRound = 0;
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          mainRound += 1;
          if (mainRound === 1) {
            return {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  function: {
                    name: 'run_command',
                    arguments: { command: 'pytest -q' },
                  },
                },
              ],
            };
          }
          const toolResult = request.messages.findLast(
            (message) => message.role === 'tool',
          );
          assert.match(toolResult.content, /User denied shell command permission/u);
          return { role: 'assistant', content: 'I will not retry without permission.' };
        },
      },
      feedbackClient: {
        async chat() {
          feedbackCalled = true;
          return { role: 'assistant', content: 'Unexpected feedback.' };
        },
      },
      tools: {
        execute: async () => ({
          ok: false,
          content: 'User denied shell command permission',
        }),
      },
    });

    await agent.run('Run tests');

    assert.equal(feedbackCalled, false);
  });

  it('preserves command failures when the feedback model errors', async () => {
    let mainRound = 0;
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          mainRound += 1;
          if (mainRound === 1) {
            return {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  function: {
                    name: 'run_command',
                    arguments: { command: 'pytest -q' },
                  },
                },
              ],
            };
          }
          const toolResult = request.messages.findLast(
            (message) => message.role === 'tool',
          );
          assert.match(toolResult.content, /AssertionError: expected 2, got 3/u);
          assert.match(toolResult.content, /Feedback model request failed: offline/u);
          return { role: 'assistant', content: 'The test failed; I will investigate.' };
        },
      },
      feedbackClient: {
        model: 'qwen2.5-coder:7b',
        async chat() {
          throw new Error('offline');
        },
      },
      tools: {
        execute: async () => ({
          ok: false,
          content: 'Command exited with code 1\nAssertionError: expected 2, got 3',
        }),
      },
    });

    await agent.run('Run tests');
  });

  it('does not execute text-encoded calls to unknown tools', async () => {
    let executed = false;
    const agent = new OllamaAgent({
      client: {
        chat: async () => ({
          role: 'assistant',
          content: JSON.stringify({
            name: 'web_fetch',
            parameters: { url: 'https://example.invalid' },
          }),
        }),
      },
      tools: {
        execute: async () => {
          executed = true;
          return { ok: true, content: 'unexpected' };
        },
      },
    });

    const answer = await agent.run('Fetch something');

    assert.equal(executed, false);
    assert.match(answer, /web_fetch/u);
  });

  it('keeps follow-up history until explicitly cleared', async () => {
    const requests = [];
    const client = {
      async chat(request) {
        requests.push(request);
        return { role: 'assistant', content: `answer ${requests.length}` };
      },
    };
    const agent = new OllamaAgent({
      client,
      tools: { execute: async () => ({ ok: true, content: '' }) },
    });

    await agent.run('remember maple');
    await agent.run('what did I say?');
    assert.equal(
      requests[1].messages.some(
        (message) => message.role === 'user' && message.content === 'remember maple',
      ),
      true,
    );

    agent.clearHistory();
    await agent.run('new topic');
    assert.equal(
      requests[2].messages.some(
        (message) => message.role === 'user' && message.content === 'remember maple',
      ),
      false,
    );
  });

  it('rejects when the model exceeds the tool-round limit', async () => {
    const client = {
      async chat() {
        return {
          role: 'assistant',
          content: '',
          tool_calls: [{ function: { name: 'unknown', arguments: {} } }],
        };
      },
    };
    const agent = new OllamaAgent({
      client,
      maxToolRounds: 1,
      tools: { execute: async () => ({ ok: false, content: 'unknown tool' }) },
    });

    await assert.rejects(agent.run('keep calling tools'), /Maximum tool-call rounds/u);
  });

  it('rejects empty prompts and empty final answers', async () => {
    let calls = 0;
    const agent = new OllamaAgent({
      client: {
        async chat() {
          calls += 1;
          return { role: 'assistant', content: '' };
        },
      },
      tools: { execute: async () => ({ ok: true, content: '' }) },
    });

    await assert.rejects(agent.run(' '), /Prompt must not be empty/u);
    await assert.rejects(agent.run('hello'), /empty final answer/u);
    assert.equal(calls, 2);
  });

  it('retries once when Ollama returns an empty final response', async () => {
    const thinking = [];
    const agent = new OllamaAgent({
      client: {
        think: true,
        async chat(request) {
          thinking.push(request.think ?? this.think);
          if (thinking.length === 1) {
            throw new Error('Ollama returned an empty final response');
          }
          return { role: 'assistant', content: 'Recovered response.' };
        },
      },
      tools: { execute: async () => ({ ok: true, content: '' }) },
    });

    assert.equal(await agent.run('Continue'), 'Recovered response.');
    assert.equal(await agent.run('Next request'), 'Recovered response.');
    assert.deepEqual(thinking, [true, false, true]);
  });

  it('turns thinking off when the only output was inline reasoning', async () => {
    const thinking = [];
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          thinking.push(request.think);
          return { role: 'assistant', content: '<think>Working through the answer</think>' };
        },
      },
      tools: { execute: async () => ({ ok: true, content: '' }) },
    });

    await assert.rejects(agent.run('Continue'), /empty final answer/u);
    assert.deepEqual(thinking, [undefined, false]);
  });
});

describe('OllamaAgent refusals', () => {
  it('warns after repeated refusals and ends the run when the model keeps trying', async () => {
    let round = 0;
    const seen = [];
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          round += 1;
          const last = request.messages.findLast((message) => message.role === 'tool');
          if (last) seen.push(last.content);
          // A different workaround every time: sed, perl, python ...
          return { role: 'assistant', content: '', tool_calls: [{ function: { name: 'run_command', arguments: { command: `fix-it --way ${round}` } } }] };
        },
      },
      tools: {
        execute: async () => ({ ok: false, denied: true, content: 'Refused: the file is locked.' }),
      },
    });
    const events = [];
    await agent.run('Fix the test', { onEvent: (event) => events.push(event) }).catch(() => {});
    assert.ok(round <= 7, `the model got ${round} rounds`);
    assert.ok(seen.some((content) => /Runtime notice\] 3 of your actions were refused/u.test(content)));
    assert.ok(events.some((event) => event.type === 'stopped' && /refused actions/u.test(event.reason)));
  });
});

describe('OllamaAgent failure streaks', () => {
  it('hints after several failed calls in a row and stops a run that keeps failing', async () => {
    let round = 0;
    const seen = [];
    const agent = new OllamaAgent({
      client: {
        async chat(request) {
          round += 1;
          const last = request.messages.findLast((message) => message.role === 'tool');
          if (last) seen.push(last.content);
          return { role: 'assistant', content: '', tool_calls: [{ function: { name: 'edit_file', arguments: { path: 'a.kt', old_string: `v${round}`, new_string: `w${round}` } } }] };
        },
      },
      tools: { execute: async () => ({ ok: false, content: 'old_string was not found' }) },
    });
    const events = [];
    await agent.run('fix', { onEvent: (event) => events.push(event) }).catch(() => {});
    assert.ok(round <= 11, `${round} rounds`);
    assert.ok(seen.some((content) => /last 5 tool calls all failed/u.test(content)));
    assert.ok(events.some((event) => event.type === 'stopped' && /10 failed tool calls in a row/u.test(event.reason)));
  });
});

describe('requireToolUse', () => {
  const tools = (calls) => ({
    schemas: [{ type: 'function', function: { name: 'write_file', description: 'Write a file', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } } } } }],
    async execute(name, args) {
      calls.push({ name, args });
      return { ok: true, content: 'written' };
    },
  });

  it('reminds a model that answers with code instead of tools, then switches it to text tool mode', async () => {
    const requests = [];
    const client = {
      async chat(request) {
        requests.push(request);
        if (requests.length <= 2) return { role: 'assistant', content: 'I have implemented Board.kt:\n```kotlin\nclass Board\n```' };
        if (requests.length === 3) return { role: 'assistant', content: '<tool_call>{"name": "write_file", "arguments": {"path": "Board.kt", "content": "class Board"}}</tool_call>' };
        return { role: 'assistant', content: 'Done.' };
      },
    };
    const calls = [];
    const events = [];
    const agent = new OllamaAgent({ client, tools: tools(calls), requireToolUse: true });
    const answer = await agent.run('Write Board.kt', { onEvent: (event) => events.push(event) });
    assert.equal(answer, 'Done.');
    assert.deepEqual(calls.map((call) => call.args.path), ['Board.kt']);
    assert.ok(events.some((event) => event.type === 'tool_mode' && event.mode === 'text'));
    // The third request no longer sends native tools; they are described in the system prompt.
    assert.equal(requests[2].tools, undefined);
    assert.match(requests[2].messages[0].content, /<tool_call>/u);
  });

  it('gives up after two reminders, so a model that never calls tools cannot loop', async () => {
    let requests = 0;
    const client = { async chat() { requests += 1; return { role: 'assistant', content: 'Here is the code: class Board' }; } };
    const agent = new OllamaAgent({ client, tools: tools([]), requireToolUse: true });
    const answer = await agent.run('Write Board.kt');
    assert.match(answer, /class Board/u);
    assert.equal(requests, 3);
  });

  it('is off by default: a plain answer without tools is accepted', async () => {
    let requests = 0;
    const client = { async chat() { requests += 1; return { role: 'assistant', content: 'Hello.' }; } };
    const agent = new OllamaAgent({ client, tools: tools([]) });
    assert.equal(await agent.run('Hi'), 'Hello.');
    assert.equal(requests, 1);
  });
});
