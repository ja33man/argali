/**
 * Query-aware pruning of tool results that later events made stale, without a
 * model. Generic compaction trims by age and cannot know what the next step
 * needs; some results, though, are known to be useless:
 *
 * - a file read, when the file was written or edited afterwards (the old text
 *   misleads: edits copied from it fail with "old_string not found");
 * - a file read, a search or a listing repeated later with the same arguments;
 * - the output of a command that was run again later (only its error lines
 *   are kept, so the model still sees what failed before).
 *
 * Changing an early message invalidates the server's prompt cache from that
 * point, so callers prune only when enough text would go (`minChars`).
 */

const READ_TOOLS = new Set(['read_file']);
const WRITE_TOOLS = new Set(['write_file', 'edit_file']);
const REPEATABLE_TOOLS = new Set(['search_text', 'glob', 'list_files']);
const PRUNED_MARK = '[outdated';
const MIN_PRUNABLE_RESULT_CHARS = 300;
const MAX_KEPT_ERROR_LINES = 12;

function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return {};
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
}

/** The tool calls in an assistant message: native ones, or <tool_call> blocks in text mode. */
function callsOf(message) {
  if (Array.isArray(message.tool_calls)) {
    return message.tool_calls.map((call) => ({ name: call?.function?.name, args: parseArgs(call?.function?.arguments) }));
  }
  if (typeof message.content !== 'string' || !message.content.includes('<tool_call>')) return [];
  const calls = [];
  for (const match of message.content.matchAll(/<tool_call>([\s\S]*?)<\/tool_call>/gu)) {
    const parsed = parseArgs(match[1]);
    calls.push({ name: parsed.name, args: parseArgs(parsed.arguments) });
  }
  return calls;
}

function isToolResult(message) {
  return message.role === 'tool' || (message.role === 'user' && typeof message.content === 'string' && message.content.startsWith('[Tool result:'));
}

function failed(content) {
  return /^(\[Tool result: \w+\]\n)?(Refused|Tool error|Tool \w+ failed|User denied|Error)/u.test(content);
}

/** Pairs every tool result with the call that produced it: [{ index, name, args, ok }]. */
export function toolEvents(messages) {
  const events = [];
  let pending = [];
  messages.forEach((message, index) => {
    if (message.role === 'assistant') {
      pending = callsOf(message);
      return;
    }
    if (isToolResult(message) && pending.length) {
      const call = pending.shift();
      events.push({ index, name: call.name, args: call.args, ok: !failed(String(message.content ?? '')) });
    }
  });
  return events;
}

function errorLines(text) {
  const lines = String(text).split('\n').filter((line) => /\b(error|fail(ed|ure)?|exception|assert|expected|cannot|unresolved)\b|^e: /iu.test(line));
  return lines.slice(0, MAX_KEPT_ERROR_LINES);
}

/**
 * Replacement text for each stale tool result: Map(index -> new content).
 * The last tool result is never touched.
 */
export function staleResults(messages) {
  const events = toolEvents(messages);
  const replacements = new Map();
  const lastIndex = events.at(-1)?.index;
  events.forEach((event, position) => {
    if (event.index === lastIndex) return;
    const content = String(messages[event.index].content ?? '');
    if (content.length < MIN_PRUNABLE_RESULT_CHARS || content.includes(PRUNED_MARK)) return;
    const later = events.slice(position + 1);
    const prefix = messages[event.index].role === 'user' ? `[Tool result: ${event.name}]\n` : '';
    const file = event.args?.path;
    if (READ_TOOLS.has(event.name) && file) {
      if (later.some((item) => WRITE_TOOLS.has(item.name) && item.ok && item.args?.path === file)) {
        replacements.set(event.index, `${prefix}${PRUNED_MARK}: ${file} was changed after this read; read it again if you need its current text]`);
        return;
      }
      const same = (item) => item.name === event.name && item.args?.path === file && item.args?.offset === event.args?.offset && item.args?.limit === event.args?.limit;
      if (later.some(same)) replacements.set(event.index, `${prefix}${PRUNED_MARK}: ${file} was read again later; see the newer result]`);
      return;
    }
    if (REPEATABLE_TOOLS.has(event.name) && later.some((item) => item.name === event.name && JSON.stringify(item.args) === JSON.stringify(event.args))) {
      replacements.set(event.index, `${prefix}${PRUNED_MARK}: the same ${event.name} ran again later; see the newer result]`);
      return;
    }
    if (event.name === 'run_command' && event.args?.command && later.some((item) => item.name === 'run_command' && item.args?.command === event.args.command)) {
      const errors = errorLines(content.slice(prefix.length));
      replacements.set(event.index, `${prefix}${PRUNED_MARK}: \`${event.args.command}\` ran again later; this earlier run's error lines${errors.length ? `:\n${errors.join('\n')}` : ': none'}]`);
    }
  });
  return replacements;
}

/**
 * Applies staleResults when at least `minChars` characters would be saved.
 * Returns the number of characters removed (0 when nothing changed).
 */
export function pruneStaleResults(messages, { minChars = 0 } = {}) {
  const replacements = staleResults(messages);
  let saved = 0;
  for (const [index, content] of replacements) saved += String(messages[index].content ?? '').length - content.length;
  if (!replacements.size || saved < minChars) return 0;
  for (const [index, content] of replacements) messages[index] = { ...messages[index], content };
  return saved;
}
