import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OllamaClient } from '../src/ollama-client.js';

function streamResponse(frames) {
  const body = `${frames.map((frame) => JSON.stringify(frame)).join('\n')}\n`;
  return new Response(body, {
    headers: { 'content-type': 'application/x-ndjson' },
  });
}

describe('OllamaClient', () => {
  it('streams text and waits for the final done frame', async () => {
    const fetchImpl = async () =>
      streamResponse([
        { message: { role: 'assistant', content: 'Hel' }, done: false },
        { message: { role: 'assistant', content: 'lo' }, done: true },
      ]);
    const client = new OllamaClient({ model: 'exact:tag', fetchImpl });
    const chunks = [];

    const message = await client.chat({
      messages: [{ role: 'user', content: 'hi' }],
      onText: (chunk) => chunks.push(chunk),
    });

    assert.equal(message.content, 'Hello');
    assert.deepEqual(chunks, ['Hel', 'lo']);
  });

  it('preserves complete tool calls from the final frame', async () => {
    const call = {
      function: {
        name: 'read_file',
        arguments: { path: 'README.md' },
      },
    };
    const client = new OllamaClient({
      fetchImpl: async () =>
        streamResponse([
          {
            message: { role: 'assistant', content: '', tool_calls: [call] },
            done: true,
          },
        ]),
    });

    const message = await client.chat({
      messages: [{ role: 'user', content: 'read it' }],
    });
    assert.deepEqual(message.tool_calls, [call]);
  });

  it('sends bounded prediction and keep-alive options when configured', async () => {
    let requestBody;
    const client = new OllamaClient({
      model: 'qwen2.5-coder:7b',
      numCtx: 4096,
      numPredict: 512,
      keepAlive: 0,
      fetchImpl: async (_url, init) => {
        requestBody = JSON.parse(init.body);
        return streamResponse([
          { message: { role: 'assistant', content: 'diagnosis' }, done: true },
        ]);
      },
    });

    await client.chat({ messages: [{ role: 'user', content: 'diagnose' }] });

    assert.equal(requestBody.options.num_ctx, 4096);
    assert.equal(requestBody.options.num_predict, 512);
    assert.equal(requestBody.keep_alive, 0);
  });

  it('supports a bounded keep-alive duration for the primary model', async () => {
    let requestBody;
    const client = new OllamaClient({
      model: 'qwen2.5-coder:14b',
      keepAlive: '5m',
      fetchImpl: async (_url, init) => {
        requestBody = JSON.parse(init.body);
        return streamResponse([
          { message: { role: 'assistant', content: 'ready' }, done: true },
        ]);
      },
    });

    await client.chat({ messages: [{ role: 'user', content: 'ready?' }] });

    assert.equal(requestBody.keep_alive, '5m');
  });

  it('accumulates tool calls streamed one per frame (qwen3 shape)', async () => {
    const callA = { id: 'call_a', function: { index: 0, name: 'read_file', arguments: { path: 'a.txt' } } };
    const callB = { id: 'call_b', function: { index: 1, name: 'read_file', arguments: { path: 'b.txt' } } };
    const client = new OllamaClient({
      fetchImpl: async () =>
        streamResponse([
          { message: { role: 'assistant', content: '', thinking: 'plan' }, done: false },
          { message: { role: 'assistant', content: '', tool_calls: [callA] }, done: false },
          { message: { role: 'assistant', content: '', tool_calls: [callB] }, done: false },
          // A repeated id must not cause a duplicate execution.
          { message: { role: 'assistant', content: '', tool_calls: [callB] }, done: false },
          {
            message: { role: 'assistant', content: '' },
            done: true,
            done_reason: 'stop',
            prompt_eval_count: 134,
            eval_count: 150,
            total_duration: 17_064_136_295,
            load_duration: 9_556_094_667,
          },
        ]),
    });
    const thoughts = [];

    const message = await client.chat({
      messages: [{ role: 'user', content: 'read both' }],
      onThinking: (chunk) => thoughts.push(chunk),
    });

    assert.deepEqual(message.tool_calls, [callA, callB]);
    assert.deepEqual(thoughts, ['plan']);
    assert.equal(message.thinking, 'plan');
    assert.equal(message.stats.promptTokens, 134);
    assert.equal(message.stats.outputTokens, 150);
    assert.equal(message.stats.loadDurationMs, 9556);
    // Thinking and stats must not be serialized back into history.
    assert.deepEqual(Object.keys(message).sort(), ['content', 'role', 'tool_calls']);
  });

  it('sends the think option only when configured', async () => {
    const bodies = [];
    const fetchImpl = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return streamResponse([{ message: { role: 'assistant', content: 'ok' }, done: true }]);
    };
    await new OllamaClient({ fetchImpl }).chat({ messages: [{ role: 'user', content: 'x' }] });
    await new OllamaClient({ fetchImpl, think: false }).chat({ messages: [{ role: 'user', content: 'x' }] });

    assert.equal(Object.hasOwn(bodies[0], 'think'), false);
    assert.equal(bodies[1].think, false);
  });

  it('rejects malformed NDJSON instead of skipping a frame', async () => {
    const client = new OllamaClient({
      fetchImpl: async () =>
        new Response('not-json\n', {
          headers: { 'content-type': 'application/x-ndjson' },
        }),
    });

    await assert.rejects(
      client.chat({ messages: [{ role: 'user', content: 'test' }] }),
      /Invalid Ollama stream JSON on line 1/u,
    );
  });

  it('rejects streams that end without done=true', async () => {
    const client = new OllamaClient({
      fetchImpl: async () =>
        streamResponse([
          { message: { role: 'assistant', content: 'partial' }, done: false },
        ]),
    });

    await assert.rejects(
      client.chat({ messages: [{ role: 'user', content: 'test' }] }),
      /ended before the final done frame/u,
    );
  });

  it('surfaces HTTP failures with the response body', async () => {
    const client = new OllamaClient({
      fetchImpl: async () => new Response('model missing', { status: 404 }),
    });

    await assert.rejects(
      client.chat({ messages: [{ role: 'user', content: 'test' }] }),
      /HTTP 404: model missing/u,
    );
  });

  it('discovers exact model tags without substitution', async () => {
    const client = new OllamaClient({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            models: [{ name: 'llama3.1:8b' }, { name: 'custom:tag' }],
          }),
          { status: 200 },
        ),
    });

    assert.deepEqual(await client.listModels(), ['custom:tag', 'llama3.1:8b']);
  });

  it('retries when the model is still loading past the fetch header timeout', async () => {
    let calls = 0;
    const waits = [];
    const fetchImpl = async () => {
      calls += 1;
      if (calls < 3) {
        const error = new TypeError('fetch failed');
        error.cause = Object.assign(new Error('Headers Timeout Error'), { code: 'UND_ERR_HEADERS_TIMEOUT' });
        throw error;
      }
      return new Response('{"message":{"role":"assistant","content":"ok"},"done":true}\n', { status: 200 });
    };
    const client = new OllamaClient({ fetchImpl });
    const result = await client.chat({ messages: [{ role: 'user', content: 'hi' }], onWait: (text) => waits.push(text) });
    assert.equal(result.content, 'ok');
    assert.equal(calls, 3);
    assert.equal(waits.length, 2);
  });

  it('explains connection failures instead of "fetch failed"', async () => {
    const fetchImpl = async () => {
      const error = new TypeError('fetch failed');
      error.cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' });
      throw error;
    };
    const client = new OllamaClient({ fetchImpl });
    await assert.rejects(client.chat({ messages: [{ role: 'user', content: 'hi' }] }), /Request to Ollama failed: connect ECONNREFUSED/u);
  });

  it('aborts a stream that stops sending frames', async () => {
    const fetchImpl = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"message":{"role":"assistant","content":"{"},"done":false}\n'));
        // then silence: never closes
      },
    }), { status: 200 });
    const client = new OllamaClient({ fetchImpl, idleTimeoutMs: 50, firstFrameTimeoutMs: 1_000 });
    await assert.rejects(client.chat({ messages: [{ role: 'user', content: 'hi' }] }), (error) => error.name === 'StreamStalledError' && /no output for 0 s/u.test(error.message));
  });
});
