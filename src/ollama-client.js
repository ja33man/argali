const MAX_ERROR_BYTES = 8 * 1024;

function nsToMs(value) {
  return typeof value === 'number' ? Math.round(value / 1e6) : undefined;
}

function requestSignal(signal, timeoutMs) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

function parseFrame(line, lineNumber) {
  let frame;
  try {
    frame = JSON.parse(line);
  } catch (error) {
    const detail = error instanceof Error ? `: ${error.message}` : '';
    throw new Error(`Invalid Ollama stream JSON on line ${lineNumber}${detail}`);
  }

  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
    throw new Error(`Invalid Ollama stream frame on line ${lineNumber}`);
  }
  if (typeof frame.error === 'string') {
    throw new Error(`Ollama stream error: ${frame.error}`);
  }
  if (
    typeof frame.done !== 'boolean' ||
    !frame.message ||
    typeof frame.message !== 'object' ||
    Array.isArray(frame.message)
  ) {
    throw new Error(`Incomplete Ollama stream frame on line ${lineNumber}`);
  }
  if (
    frame.message.content !== undefined &&
    typeof frame.message.content !== 'string'
  ) {
    throw new Error(`Invalid Ollama message content on line ${lineNumber}`);
  }
  if (
    frame.message.tool_calls !== undefined &&
    !Array.isArray(frame.message.tool_calls)
  ) {
    throw new Error(`Invalid Ollama tool calls on line ${lineNumber}`);
  }
  return frame;
}

const MAX_LOAD_RETRIES = 3;
// A stream that goes silent never recovers on its own (seen with constrained
// JSON decoding). Allow time for loading and prompt processing before the
// first frame, then expect frames to keep coming.
const FIRST_FRAME_TIMEOUT_MS = 300_000;
const IDLE_FRAME_TIMEOUT_MS = 120_000;

/** Network codes that mean the Ollama server could not be reached at all. */
const CONNECTION_CODES = new Set(['ECONNREFUSED', 'EHOSTDOWN', 'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);

/**
 * Whether an error means the server is unreachable (down, asleep, off the
 * network), as opposed to the model answering badly. Such a failure says
 * nothing about the model and must not count against it.
 */
export function isConnectionError(error) {
  for (let item = error, depth = 0; item && depth < 4; item = item.cause, depth += 1) {
    if (CONNECTION_CODES.has(item.code)) return true;
    if (/\b(ECONNREFUSED|EHOSTDOWN|EHOSTUNREACH|ENETUNREACH|ENETDOWN|ETIMEDOUT|ECONNRESET)\b/u.test(String(item.message ?? ''))) return true;
  }
  return false;
}

export class StreamStalledError extends Error {
  constructor(seconds) {
    super(`Ollama stopped responding (no output for ${seconds} s)`);
    this.name = 'StreamStalledError';
  }
}

function readWithTimeout(reader, timeoutMs) {
  let timer;
  return Promise.race([
    reader.read().finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      // Not unref'd: a pending read must keep the process alive until it ends or times out.
      timer = setTimeout(() => reject(new StreamStalledError(Math.round(timeoutMs / 1000))), timeoutMs);
    }),
  ]);
}

/**
 * Node's fetch gives up when response headers take longer than 300 s, and
 * Ollama sends none until the model is loaded. A cold load of a large model
 * (or one partly in RAM, or a busy disk) can take that long; Ollama keeps
 * loading, so retrying the same request is the right recovery.
 */
async function fetchWithLoadRetry(fetchImpl, url, init, onRetry) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetchImpl(url, init);
    } catch (error) {
      const code = error?.cause?.code;
      if (code === 'UND_ERR_HEADERS_TIMEOUT' && attempt < MAX_LOAD_RETRIES && !init.signal?.aborted) {
        onRetry?.(attempt + 1);
        continue;
      }
      if (error?.message === 'fetch failed' && error.cause) {
        const detail = code === 'UND_ERR_HEADERS_TIMEOUT'
          ? 'Ollama did not answer in time (is the model still loading? check /ps)'
          : error.cause.message || code;
        throw new Error(`Request to Ollama failed: ${detail}`, { cause: error.cause });
      }
      throw error;
    }
  }
}

export class OllamaClient {
  constructor({
    baseUrl = process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434',
    model = process.env['OLLAMA_MODEL'] ?? 'qwen2.5-coder:14b',
    numCtx = 16_384,
    numPredict,
    timeoutMs = 120_000,
    keepAlive,
    think,
    temperature,
    seed,
    firstFrameTimeoutMs = FIRST_FRAME_TIMEOUT_MS,
    idleTimeoutMs = IDLE_FRAME_TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.model = model;
    this.numCtx = numCtx;
    this.numPredict = numPredict;
    this.timeoutMs = timeoutMs;
    this.keepAlive = keepAlive;
    this.think = think;
    this.temperature = temperature;
    this.seed = seed;
    this.firstFrameTimeoutMs = firstFrameTimeoutMs;
    this.idleTimeoutMs = idleTimeoutMs;
    this.fetchImpl = fetchImpl;
    if (typeof fetchImpl !== 'function') {
      throw new Error('Node.js fetch is required');
    }
  }

  async listModels({ signal } = {}) {
    const response = await this.fetchImpl(`${this.baseUrl}/api/tags`, {
      signal: requestSignal(signal, this.timeoutMs),
    });
    if (!response.ok) {
      const body = (await response.text()).slice(0, MAX_ERROR_BYTES);
      throw new Error(
        `Ollama model discovery failed with HTTP ${response.status}: ${body}`,
      );
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      const detail = error instanceof Error ? `: ${error.message}` : '';
      throw new Error(`Ollama returned invalid /api/tags JSON${detail}`);
    }
    if (!payload || !Array.isArray(payload.models)) {
      throw new Error('Ollama /api/tags response has no models array');
    }
    const models = payload.models.map((item) => item?.name);
    if (models.some((name) => typeof name !== 'string' || name.length === 0)) {
      throw new Error('Ollama /api/tags contains a model without a name');
    }
    return [...new Set(models)].sort();
  }

  /**
   * Model metadata from /api/show: capabilities (tools, thinking, vision,
   * ...) and the trained context length. Older Ollama versions do not report
   * capabilities; callers treat `undefined` as "unknown".
   */
  async showModel(model = this.model, { signal } = {}) {
    const response = await this.fetchImpl(`${this.baseUrl}/api/show`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: requestSignal(signal, this.timeoutMs),
    });
    if (!response.ok) {
      const body = (await response.text()).slice(0, MAX_ERROR_BYTES);
      throw new Error(`Ollama /api/show failed with HTTP ${response.status}: ${body}`);
    }
    const payload = await response.json();
    const info = payload?.model_info && typeof payload.model_info === 'object' ? payload.model_info : {};
    const contextKey = Object.keys(info).find((key) => key.endsWith('.context_length'));
    return {
      model,
      capabilities: Array.isArray(payload?.capabilities) ? payload.capabilities : undefined,
      contextLength: contextKey ? Number(info[contextKey]) || undefined : undefined,
      family: payload?.details?.family,
      parameterSize: payload?.details?.parameter_size,
      quantization: payload?.details?.quantization_level,
    };
  }

  /** Models currently loaded in memory (/api/ps). */
  async runningModels({ signal } = {}) {
    const response = await this.fetchImpl(`${this.baseUrl}/api/ps`, {
      signal: requestSignal(signal, this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Ollama /api/ps failed with HTTP ${response.status}`);
    const payload = await response.json();
    return Array.isArray(payload?.models) ? payload.models : [];
  }

  /** Downloads a model (/api/pull), reporting progress as text. */
  async pull(model, { onProgress, signal } = {}) {
    const response = await this.fetchImpl(`${this.baseUrl}/api/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, stream: true }),
      signal,
    });
    if (!response.ok || !response.body) throw new Error(`Pulling ${model} failed with HTTP ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let status = '';
    let lastReport = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const frame = JSON.parse(line);
        if (frame.error) throw new Error(`Pulling ${model} failed: ${frame.error}`);
        status = frame.status ?? status;
        if (onProgress && Date.now() - lastReport > 1_000) {
          lastReport = Date.now();
          onProgress(frame.total ? `${status} ${Math.round(((frame.completed ?? 0) / frame.total) * 100)}% of ${(frame.total / 1024 ** 3).toFixed(1)} GB` : status);
        }
      }
    }
    if (status !== 'success') throw new Error(`Pulling ${model} did not finish (last status: ${status || 'none'})`);
  }

  /** Frees a model's memory on the server right away. */
  async unload(model = this.model) {
    try {
      await this.fetchImpl(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, keep_alive: 0 }),
      });
    } catch {
      // best effort
    }
  }

  async version({ signal } = {}) {
    const response = await this.fetchImpl(`${this.baseUrl}/api/version`, {
      signal: requestSignal(signal, this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Ollama /api/version failed with HTTP ${response.status}`);
    return (await response.json())?.version;
  }

  async chat({ messages, tools, format, signal, onText, onThinking, think, numPredict, onWait } = {}) {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new Error('Ollama chat requires at least one message');
    }

    const response = await fetchWithLoadRetry(this.fetchImpl, `${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages,
        tools,
        stream: true,
        options: {
          num_ctx: this.numCtx,
          ...((numPredict ?? this.numPredict) === undefined
            ? {}
            : { num_predict: numPredict ?? this.numPredict }),
          ...(this.temperature === undefined ? {} : { temperature: this.temperature }),
          ...(this.seed === undefined ? {} : { seed: this.seed }),
        },
        ...(this.keepAlive === undefined
          ? {}
          : { keep_alive: this.keepAlive }),
        ...((think ?? this.think) === undefined ? {} : { think: think ?? this.think }),
        // A JSON schema here makes Ollama constrain the output (structured outputs).
        ...(format === undefined ? {} : { format }),
      }),
      signal: requestSignal(signal, this.timeoutMs),
    }, (attempt) => onWait?.(`model is still loading (retry ${attempt})`));
    if (!response.ok) {
      const body = (await response.text()).slice(0, MAX_ERROR_BYTES);
      throw new Error(
        `Ollama chat failed with HTTP ${response.status}: ${body}`,
      );
    }
    if (!response.body) {
      throw new Error('Ollama response did not contain a stream');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let lineNumber = 0;
    let done = false;
    let content = '';
    let thinking = '';
    const toolCalls = [];
    let finalFrame;

    const consumeLine = (line) => {
      if (!line.trim()) return;
      lineNumber += 1;
      const frame = parseFrame(line, lineNumber);
      const message = frame.message;
      if (typeof message.thinking === 'string' && message.thinking) {
        thinking += message.thinking;
        onThinking?.(message.thinking);
      }
      if (message.content) {
        content += message.content;
        onText?.(message.content);
      }
      // Ollama may stream each tool call in its own frame; accumulate them
      // instead of keeping only the latest frame's calls.
      if (message.tool_calls?.length) {
        for (const call of message.tool_calls) {
          const id = call?.id;
          if (id && toolCalls.some((existing) => existing?.id === id)) continue;
          toolCalls.push(call);
        }
      }
      if (frame.done) {
        done = true;
        finalFrame = frame;
      }
    };

    try {
      while (!done) {
        let chunk;
        try {
          chunk = await readWithTimeout(reader, lineNumber === 0 ? this.firstFrameTimeoutMs : this.idleTimeoutMs);
        } catch (error) {
          if (error instanceof StreamStalledError) reader.cancel().catch(() => {});
          throw error;
        }
        const { value, done: streamEnded } = chunk;
        if (streamEnded) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/u);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          consumeLine(line);
          if (done) break;
        }
      }
      buffer += decoder.decode();
      if (!done && buffer.trim()) consumeLine(buffer);
    } finally {
      reader.releaseLock();
    }

    if (!done) {
      throw new Error('Ollama stream ended before the final done frame');
    }
    if (!content.trim() && toolCalls.length === 0) {
      throw new Error('Ollama returned an empty final response');
    }

    const result = {
      role: 'assistant',
      content,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    };
    // Non-enumerable so they are never echoed back to Ollama in history.
    Object.defineProperty(result, 'thinking', { value: thinking });
    Object.defineProperty(result, 'stats', {
      value: {
        promptTokens: finalFrame.prompt_eval_count,
        outputTokens: finalFrame.eval_count,
        totalDurationMs: nsToMs(finalFrame.total_duration),
        loadDurationMs: nsToMs(finalFrame.load_duration),
        evalDurationMs: nsToMs(finalFrame.eval_duration),
        promptEvalDurationMs: nsToMs(finalFrame.prompt_eval_duration),
        thinkingChars: thinking.length,
        doneReason: finalFrame.done_reason,
      },
    });
    return result;
  }
}
