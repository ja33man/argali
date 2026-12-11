function normalizeTextToolCalls(values, TOOL_NAMES) {
  if (!Array.isArray(values) || values.length === 0) return undefined;
  const calls = [];
  for (const value of values) {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).length !== 2 ||
      typeof value.name !== 'string' ||
      !TOOL_NAMES.has(value.name)
    ) {
      return undefined;
    }

    const argumentsKey = Object.hasOwn(value, 'parameters')
      ? 'parameters'
      : Object.hasOwn(value, 'arguments')
        ? 'arguments'
        : undefined;
    if (!argumentsKey) return undefined;

    calls.push({
      function: {
        name: value.name,
        arguments: value[argumentsKey],
      },
    });
  }
  return calls;
}




function parseJsonToolCallText(text, TOOL_NAMES) {
  text = text.trim();
  if (text.startsWith('[') && text.endsWith(']')) {
    try {
      return normalizeTextToolCalls(JSON.parse(text), TOOL_NAMES);
    } catch {
      return undefined;
    }
  }

  const values = [];
  let position = 0;
  while (position < text.length) {
    while (/\s/u.test(text[position] ?? '')) position += 1;
    if (text[position] !== '{') return undefined;

    const start = position;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (; position < text.length; position += 1) {
      const character = text[position];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === '{') depth += 1;
      else if (character === '}') {
        depth -= 1;
        if (depth === 0) {
          position += 1;
          break;
        }
      }
    }
    if (depth !== 0 || inString) return undefined;

    let value;
    try {
      value = JSON.parse(text.slice(start, position));
    } catch {
      return undefined;
    }
    values.push(value);
  }
  return normalizeTextToolCalls(values, TOOL_NAMES);
}

function malformedTextToolCall(text, TOOL_NAMES) {
  try {
    JSON.parse(text);
    return undefined;
  } catch {
    const name = /^\s*\{\s*"name"\s*:\s*"([^"]+)"/u.exec(text)?.[1];
    if (!name || !TOOL_NAMES.has(name)) return undefined;
    const call = {
      function: {
        name,
        arguments: {},
      },
    };
    Object.defineProperty(call, 'toolArgumentError', {
      value: 'Tool arguments are not valid JSON',
    });
    return call;
  }
}

const THINK_BLOCK = /<think>[\s\S]*?(?:<\/think>|$)/gu;
const HERMES_BLOCK = /<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>|$)/gu;

/** Text before the first <tool_call> block, for showing a model's preamble. */
export function proseBeforeToolCall(content) {
  const text = stripThinking(content);
  const index = text.search(/<tool_call>|^```/mu);
  return index > 0 ? text.slice(0, index).trim() : '';
}

/** Removes inline <think>...</think> reasoning that some templates emit in content. */
export function stripThinking(content) {
  return content.replace(THINK_BLOCK, '').trim();
}

/**
 * Recognizes tool calls that a model wrote as text instead of using native
 * tool_calls. Only complete JSON objects naming a registered tool are
 * accepted; a malformed object that clearly names a registered tool becomes a
 * call carrying toolArgumentError so the model is told to retry.
 */
export function parseTextToolCalls(content, toolNames) {
  const response = stripThinking(content);
  const hermesBlocks = [...response.matchAll(HERMES_BLOCK)];
  if (hermesBlocks.length > 0) {
    const calls = hermesBlocks.flatMap((block) => {
      const parsed = parseJsonToolCallText(block[1], toolNames);
      return parsed ?? [malformedTextToolCall(block[1], toolNames)].filter(Boolean);
    });
    if (calls.length > 0) return calls;
  }
  const fencedBlocks = [
    ...response.matchAll(
      /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*(?:\r?\n|$)/gimu,
    ),
  ];
  if (fencedBlocks.length > 0) {
    const calls = fencedBlocks.flatMap((block) => {
      const parsed = parseJsonToolCallText(block[1], toolNames);
      return parsed ?? [malformedTextToolCall(block[1], toolNames)].filter(Boolean);
    });
    if (calls.length > 0) return calls;
  }
  const parsedResponse = parseJsonToolCallText(response, toolNames);
  if (parsedResponse) return parsedResponse;
  const malformedResponse = malformedTextToolCall(response, toolNames);
  return malformedResponse ? [malformedResponse] : undefined;
}

/**
 * Detects a tool call written as bare JSON after prose ("Let me read it.\n
 * {"name": "read_file", ...}"). Such calls are NOT executed; the agent hides
 * them and asks the model to call the tool properly. Returns the prose that
 * preceded the call, or undefined when there is no embedded call.
 */
export function findEmbeddedToolCall(content, toolNames) {
  const text = stripThinking(content);
  for (let index = 0; index < text.length; index += 1) {
    if (index > 0 && text[index - 1] !== '\n') continue;
    let cursor = index;
    while (text[cursor] === ' ' || text[cursor] === '\t') cursor += 1;
    if (text[cursor] !== '{' && text[cursor] !== '[') continue;
    const remainder = text.slice(cursor).trim();
    const calls = parseJsonToolCallText(remainder, toolNames);
    const malformed = calls ? undefined : malformedTextToolCall(remainder, toolNames);
    if (calls || malformed) {
      return { prose: text.slice(0, index).trim(), calls: calls ?? [malformed] };
    }
  }
  return undefined;
}
