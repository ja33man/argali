import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import { defaultDataDir } from './sessions.js';

/**
 * Long-term memory: facts the user asks the agent to remember are appended
 * to ~/.argali/ARGALI.md under a dedicated heading, which is loaded into
 * every session's system prompt (the same idea as GEMINI.md memories).
 */

export const MEMORY_HEADER = '## Argali Memories';
const MAX_FACT_CHARS = 500;

/** ~/.argali/ARGALI.md; OLLAMA.md is its name from before the rename and is used while it is the only one. */
export function memoryFilePath(dataDir = defaultDataDir()) {
  const current = path.join(dataDir, 'ARGALI.md');
  const legacy = path.join(dataDir, 'OLLAMA.md');
  return !existsSync(current) && existsSync(legacy) ? legacy : current;
}

/** Returns the file content with `fact` added as a bullet under MEMORY_HEADER. */
export function addMemoryEntry(content, fact) {
  const entry = `- ${fact.replace(/\s+/gu, ' ').trim()}`;
  const text = content ?? '';
  const headerIndex = text.indexOf(MEMORY_HEADER);
  if (headerIndex === -1) {
    const separator = text.trim() ? `${text.endsWith('\n') ? '' : '\n'}\n` : '';
    return `${text}${separator}${MEMORY_HEADER}\n${entry}\n`;
  }
  const sectionStart = headerIndex + MEMORY_HEADER.length;
  const nextHeading = text.slice(sectionStart).search(/\n#{1,2} /u);
  const sectionEnd = nextHeading === -1 ? text.length : sectionStart + nextHeading;
  const section = text.slice(sectionStart, sectionEnd).replace(/\s+$/u, '');
  return `${text.slice(0, sectionStart)}${section}\n${entry}\n${text.slice(sectionEnd).replace(/^\n+/u, '\n')}`;
}

export async function saveMemory(fact, { dataDir = defaultDataDir() } = {}) {
  const filePath = memoryFilePath(dataDir);
  let current = '';
  try {
    current = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(filePath, addMemoryEntry(current, fact), { mode: 0o600 });
  return filePath;
}

export function createMemoryTool({ dataDir = defaultDataDir(), onSaved } = {}) {
  return {
    schema: {
      type: 'function',
      function: {
        name: 'save_memory',
        description: 'Remember a short fact about the user or their preferences for all future sessions (e.g. "prefers pytest over unittest"). Use only when the user asks you to remember something or states a lasting preference. Requires user approval.',
        parameters: {
          type: 'object',
          properties: { fact: { type: 'string', description: 'One self-contained sentence.' } },
          required: ['fact'],
        },
      },
    },
    async handler(args, { approve }) {
      const fact = typeof args.fact === 'string' ? args.fact.trim() : '';
      if (!fact) throw new Error('Tool argument "fact" must be a non-empty string');
      if (fact.length > MAX_FACT_CHARS) throw new Error(`A memory must be at most ${MAX_FACT_CHARS} characters`);
      if (!(await approve(`Remember: ${fact}`, { tool: 'memory', fact }))) {
        return { ok: false, content: 'User declined to save this memory' };
      }
      const filePath = await saveMemory(fact, { dataDir });
      await onSaved?.(fact);
      return { ok: true, content: `Saved to long-term memory (${filePath}).` };
    },
  };
}

const TODO_STATUSES = new Set(['pending', 'in_progress', 'completed', 'cancelled']);

/**
 * write_todos keeps a visible task list for multi-step work. The model sends
 * the whole list each time; the UI renders it.
 */
export function createTodoTool({ onUpdate } = {}) {
  let todos = [];
  return {
    get todos() {
      return todos;
    },
    readOnly: true,
    schema: {
      type: 'function',
      function: {
        name: 'write_todos',
        description: 'Create or update the task list for a multi-step request. Send the complete list every time. Statuses: pending, in_progress, completed, cancelled. Keep exactly one task in_progress while working. Skip it for simple one-step requests.',
        parameters: {
          type: 'object',
          properties: {
            todos: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  description: { type: 'string' },
                  status: { type: 'string', enum: [...TODO_STATUSES] },
                },
                required: ['description', 'status'],
              },
            },
          },
          required: ['todos'],
        },
      },
    },
    async handler(args) {
      let list = args.todos;
      if (typeof list === 'string') {
        try {
          list = JSON.parse(list);
        } catch {
          throw new Error('Tool argument "todos" must be an array');
        }
      }
      if (!Array.isArray(list)) throw new Error('Tool argument "todos" must be an array');
      const normalized = list.map((item, index) => {
        const description = typeof item?.description === 'string' ? item.description.trim() : typeof item === 'string' ? item.trim() : '';
        if (!description) throw new Error(`Todo ${index + 1} has no description`);
        const status = TODO_STATUSES.has(item?.status) ? item.status : 'pending';
        return { description, status };
      });
      if (normalized.filter((item) => item.status === 'in_progress').length > 1) {
        throw new Error('Only one task can be in_progress at a time');
      }
      todos = normalized;
      onUpdate?.(todos);
      const marks = { pending: '[ ]', in_progress: '[>]', completed: '[x]', cancelled: '[-]' };
      return {
        ok: true,
        content: `Todo list updated:\n${todos.map((item) => `${marks[item.status]} ${item.description}`).join('\n')}`,
      };
    },
  };
}
