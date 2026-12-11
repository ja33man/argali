import { stripThinking } from '../text-tool-calls.js';

const MAX_WHITESPACE_RUN = 400;
const MAX_REPLY_CHARS = 60_000;
const MAX_REPLY_TOKENS = 8_192;
const MAX_THINKING_CHARS = 40_000;

/**
 * Structured model calls for build mode: the reply must be JSON matching a
 * schema. Ollama's `format` constrains decoding where supported; the reply
 * is still validated here, and invalid replies are sent back with the errors
 * for a bounded number of retries.
 */

/** Validates the JSON Schema subset build mode uses. Returns a list of errors. */
export function validateSchema(schema, value, at = '$') {
  const errors = [];
  if (!schema || typeof schema !== 'object') return errors;
  const type = schema.type;
  const typeOk = {
    object: () => value && typeof value === 'object' && !Array.isArray(value),
    array: () => Array.isArray(value),
    string: () => typeof value === 'string',
    integer: () => Number.isInteger(value),
    number: () => typeof value === 'number' && Number.isFinite(value),
    boolean: () => typeof value === 'boolean',
  };
  if (type && typeOk[type] && !typeOk[type]()) {
    errors.push(`${at} must be ${type === 'array' || type === 'object' ? `an ${type}` : `a ${type}`}`);
    return errors;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${at} must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(', ')}`);
  }
  if (type === 'string' && schema.minLength && value.trim().length < schema.minLength) {
    errors.push(`${at} must not be empty`);
  }
  if (type === 'array') {
    if (schema.minItems && value.length < schema.minItems) errors.push(`${at} needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems && value.length > schema.maxItems) errors.push(`${at} allows at most ${schema.maxItems} item(s)`);
    value.forEach((item, index) => errors.push(...validateSchema(schema.items, item, `${at}[${index}]`)));
  }
  if (type === 'object') {
    for (const key of schema.required ?? []) {
      if (value[key] === undefined || value[key] === null) errors.push(`${at}.${key} is required`);
    }
    for (const [key, propertySchema] of Object.entries(schema.properties ?? {})) {
      if (value[key] !== undefined && value[key] !== null) errors.push(...validateSchema(propertySchema, value[key], `${at}.${key}`));
    }
  }
  return errors;
}

/** Extracts the first complete JSON object from model text (fences and prose tolerated). */
export function extractJson(text) {
  const cleaned = stripThinking(text).trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // fall through to scanning
  }
  const start = cleaned.indexOf('{');
  if (start === -1) throw new Error('The reply contains no JSON object');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < cleaned.length; index += 1) {
    const character = cleaned[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
    } else if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(cleaned.slice(start, index + 1));
    }
  }
  throw new Error('The reply contains an incomplete JSON object');
}

/**
 * Asks for JSON matching `schema`. `check(value)` may return extra semantic
 * errors (e.g. unknown module names), which are fed back like schema errors.
 * Returns { value, attempts, stats }.
 */
export async function structuredCall(client, {
  system,
  user,
  schema,
  check,
  signal,
  maxAttempts = 3,
  think,
  onAttempt,
  onDegenerate,
  onWait,
}) {
  const messages = [
    {
      role: 'system',
      content: `${system}\n\nReply with a single JSON object only, no prose and no code fences. It must match this JSON schema:\n${JSON.stringify(schema)}`,
    },
    { role: 'user', content: user },
  ];
  const stats = { promptTokens: 0, outputTokens: 0, durationMs: 0, requests: 0 };
  let lastErrors = [];
  let thinkNow = think;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    onAttempt?.(attempt);
    // Watchdog: constrained JSON decoding sometimes degenerates into endless
    // whitespace, and reasoning can run away. Abort such a reply and retry
    // (without reasoning) instead of waiting for the request timeout.
    const watchdog = new AbortController();
    let degenerate;
    let whitespaceRun = 0;
    let produced = 0;
    let thought = 0;
    let thoughtText = '';
    const onText = (chunk) => {
      produced += chunk.length;
      const trimmed = chunk.replace(/\s+$/u, '');
      whitespaceRun = trimmed.length === 0 ? whitespaceRun + chunk.length : chunk.length - trimmed.length;
      if (whitespaceRun > MAX_WHITESPACE_RUN) degenerate = 'the reply degenerated into endless whitespace';
      else if (produced > MAX_REPLY_CHARS) degenerate = 'the reply was far too long';
      if (degenerate) watchdog.abort();
    };
    const onThinking = (chunk) => {
      thought += chunk.length;
      if (thoughtText.length < 20_000) thoughtText += chunk;
      if (thought > MAX_THINKING_CHARS) {
        degenerate = 'the reasoning ran too long';
        watchdog.abort();
      }
    };
    let response;
    try {
      response = await client.chat({
        messages,
        format: schema,
        signal: signal ? AbortSignal.any([signal, watchdog.signal]) : watchdog.signal,
        think: thinkNow,
        numPredict: MAX_REPLY_TOKENS,
        onText,
        onThinking,
        onWait,
      });
    } catch (error) {
      if (!degenerate && /empty final response/u.test(error?.message ?? '') && !signal?.aborted) {
        // Some thinking models answer with reasoning only; ask again without it.
        stats.requests += 1;
        lastErrors = ['the model returned reasoning but no JSON'];
        onDegenerate?.('the reply contained reasoning but no JSON', attempt);
        thinkNow = false;
        if (thoughtText.trim()) {
          // Keep the analysis: the next (non-thinking) call only has to state its conclusion.
          messages.push({
            role: 'user',
            content: `Your analysis so far was:\n${thoughtText.trim().slice(-8_000)}\n\nNow reply with only the JSON object that states the conclusion of this analysis.`,
          });
        }
        continue;
      }
      if (error?.name === 'StreamStalledError' && !signal?.aborted) {
        stats.requests += 1;
        lastErrors = [error.message];
        onDegenerate?.(error.message, attempt);
        thinkNow = false;
        continue;
      }
      if (!degenerate || signal?.aborted) throw error;
      stats.requests += 1;
      lastErrors = [`${degenerate}; retrying${thinkNow ? ' without reasoning' : ''}`];
      onDegenerate?.(degenerate, attempt);
      if (thinkNow) thinkNow = false;
      continue;
    }
    stats.requests += 1;
    stats.promptTokens += response.stats?.promptTokens ?? 0;
    stats.outputTokens += response.stats?.outputTokens ?? 0;
    stats.durationMs += response.stats?.totalDurationMs ?? 0;
    const content = typeof response.content === 'string' ? response.content : '';
    if (response.stats?.doneReason === 'length') {
      lastErrors = ['the reply hit the length limit before the JSON was complete; be more concise'];
      messages.push({ role: 'user', content: 'Your previous reply was cut off at the length limit. Reply again with a shorter, complete JSON object.' });
      thinkNow = false;
      continue;
    }
    let value;
    try {
      value = extractJson(content);
      lastErrors = validateSchema(schema, value);
      if (lastErrors.length === 0 && check) lastErrors = (await check(value)) ?? [];
    } catch (error) {
      lastErrors = [error instanceof Error ? error.message : String(error)];
    }
    if (lastErrors.length === 0) return { value, attempts: attempt, stats };
    messages.push({ role: 'assistant', content: content.slice(0, 8_000) });
    messages.push({
      role: 'user',
      content: `Your JSON has problems:\n${lastErrors.slice(0, 12).map((error) => `- ${error}`).join('\n')}\nReply again with the complete corrected JSON object only.`,
    });
  }
  const error = new Error(`The model did not produce valid JSON after ${maxAttempts} attempts: ${lastErrors.slice(0, 5).join('; ')}`);
  error.stats = stats;
  throw error;
}
