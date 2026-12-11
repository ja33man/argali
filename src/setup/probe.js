import { parseTextToolCalls } from '../text-tool-calls.js';
import { structuredCall } from '../build/structured.js';

const WEATHER_TOOL = {
  type: 'function',
  function: {
    name: 'get_weather',
    description: 'Get the current weather for a city.',
    parameters: {
      type: 'object',
      properties: { city: { type: 'string', description: 'City name' } },
      required: ['city'],
    },
  },
};

const FACTS_SCHEMA = {
  type: 'object',
  properties: {
    city: { type: 'string', minLength: 1 },
    country: { type: 'string', minLength: 1 },
    is_capital: { type: 'boolean' },
  },
  required: ['city', 'country', 'is_capital'],
};

/** About 3k tokens of code-like text: long enough that re-reading it shows in the timing. */
const CACHE_PROBE_TEXT = Array.from({ length: 120 }, (_, i) => `fun helper${i}(x: Int): Int = x * ${i} + ${i % 7} // utility number ${i}`).join('\n');

/**
 * Whether the server reuses the processed prompt when a conversation grows
 * (prefix cache). An agent resends the whole conversation every step: without
 * the cache each step re-reads all of it, so steps get slower as work goes on.
 * Some architectures (e.g. hybrid recurrent models) cannot reuse it in Ollama.
 */
export async function probePromptCache(client, { signal } = {}) {
  const messages = [
    { role: 'system', content: 'You are a coding assistant.' },
    { role: 'user', content: `Here is a file:\n${CACHE_PROBE_TEXT}\nReply with OK.` },
  ];
  const first = await client.chat({ messages, numPredict: 4, think: false, signal });
  const second = await client.chat({ messages: [...messages, { role: 'assistant', content: first.content || 'OK' }, { role: 'user', content: 'Reply with OK again.' }], numPredict: 4, think: false, signal });
  const firstMs = first.stats?.promptEvalDurationMs;
  const secondMs = second.stats?.promptEvalDurationMs;
  if (!Number.isFinite(firstMs) || !Number.isFinite(secondMs) || firstMs <= 0) return {};
  return {
    promptCache: secondMs < firstMs * 0.4,
    promptTokensPerSecond: first.stats.promptTokens ? Math.round(first.stats.promptTokens / (firstMs / 1000)) : undefined,
  };
}

/**
 * Tests one installed model on the server: speed, GPU share, a tool call and
 * a structured (JSON schema) reply. Every check reports its own result so a
 * slow or failing model still gets a row.
 */
export async function probeModel(makeClient, tag, { numCtx = 16_384, capabilities, signal } = {}) {
  const client = makeClient(tag, { numCtx, think: false });
  const result = { tag, numCtx };
  const started = Date.now();
  try {
    const reply = await client.chat({
      messages: [{ role: 'user', content: 'Write a Python function that returns the n-th Fibonacci number, with a docstring.' }],
      numPredict: 160,
      think: false,
      signal,
    });
    const stats = reply.stats ?? {};
    result.firstReplyMs = Date.now() - started;
    result.loadMs = stats.loadDurationMs;
    result.tokensPerSecond = stats.outputTokens && stats.evalDurationMs ? Math.round((stats.outputTokens / (stats.evalDurationMs / 1000)) * 10) / 10 : undefined;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  }
  try {
    const running = (await client.runningModels()).find((model) => model.name === tag || model.model === tag);
    if (running?.size) {
      result.memoryGB = Math.round((running.size / 1024 ** 3) * 10) / 10;
      result.gpuShare = Math.round(((running.size_vram ?? 0) / running.size) * 100);
    }
  } catch {
    // /api/ps unavailable
  }
  const nativeTools = !capabilities || capabilities.includes('tools');
  try {
    const reply = await client.chat({
      messages: [
        ...(nativeTools ? [] : [{ role: 'system', content: 'To call a tool reply only with <tool_call>{"name": "...", "arguments": {...}}</tool_call>. Tool: get_weather(city: string) - current weather for a city.' }]),
        { role: 'user', content: 'What is the weather in Paris right now? Use the tool.' },
      ],
      ...(nativeTools ? { tools: [WEATHER_TOOL] } : {}),
      numPredict: 300,
      think: false,
      signal,
    });
    const calls = reply.tool_calls?.length ? reply.tool_calls : parseTextToolCalls(reply.content ?? '', new Set(['get_weather'])) ?? [];
    const call = calls.find((item) => item?.function?.name === 'get_weather');
    let args = call?.function?.arguments;
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args);
      } catch {
        args = undefined;
      }
    }
    result.toolCall = call && /paris/iu.test(String(args?.city ?? '')) ? (nativeTools && reply.tool_calls?.length ? 'native' : 'text') : 'failed';
  } catch (error) {
    result.toolCall = 'failed';
    result.toolError = error instanceof Error ? error.message : String(error);
  }
  try {
    const { value, attempts } = await structuredCall(client, {
      system: 'You answer with facts.',
      user: 'Facts about Paris: the city, its country, and whether it is the capital.',
      schema: FACTS_SCHEMA,
      maxAttempts: 2,
      think: false,
      signal,
    });
    result.json = /france/iu.test(value.country) && value.is_capital === true ? (attempts === 1 ? 'ok' : 'ok after retry') : 'wrong answer';
  } catch {
    result.json = 'failed';
  }
  try {
    Object.assign(result, await probePromptCache(client, { signal }));
  } catch {
    // reported as unknown
  }
  result.totalMs = Date.now() - started;
  return result;
}

/** Turns probe rows into role suggestions; only models that passed the relevant checks qualify. */
export function chooseRoles(probes, recommendations) {
  const probeFor = (row) => probes.find((item) => item.tag === (row.installedAs ?? row.tag));
  const works = (row, needTools) => {
    const probe = probeFor(row);
    if (!probe || probe.error) return false;
    if (needTools && probe.toolCall === 'failed') return false;
    return probe.json === 'ok' || probe.json === 'ok after retry';
  };
  const speed = (row) => probeFor(row)?.tokensPerSecond ?? 0;
  const pick = (list, needTools, minSpeed) => {
    const row = list.find((item) => works(item, needTools) && speed(item) >= minSpeed);
    return row ? row.installedAs ?? row.tag : undefined;
  };
  // The coder runs as an agent (many steps over a growing conversation): prefer models whose prompt is cached.
  const cached = (list) => list.filter((row) => probeFor(row)?.promptCache !== false);
  const coder = pick(cached(recommendations.coder), true, 12) ?? pick(recommendations.coder, true, 12) ?? pick(recommendations.coder, true, 0);
  return {
    coder,
    planner: pick(recommendations.planner, false, 5) ?? coder,
    critic: pick(recommendations.critic, false, 5) ?? coder,
  };
}
